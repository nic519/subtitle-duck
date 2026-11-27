#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <ole2.h>
#include <shellapi.h>
#include <shlobj.h>
#include <atomic>
#include <cstring>
#include <cwchar>
#include <new>
#include <mutex>
#include <vector>

namespace {
enum DragEvent { Over, Leave, Drop };
using DragCallback = void (*)(int kind, LONG x, LONG y, wchar_t* paths, UINT bytes);
constexpr FORMATETC fileFormat{CF_HDROP, nullptr, DVASPECT_CONTENT, -1, TYMED_HGLOBAL};
const UINT attachMessage = RegisterWindowMessageW(L"SubtitleDuck.AttachFileDrop");
constexpr wchar_t overlayClass[] = L"SubtitleDuck.FileDropOverlay";
// The renderer publishes geometry on the Bun thread. OLE reads it on the UI thread.
std::mutex layoutMutex;
std::vector<RECT> zones;
HWND overlay = nullptr;
HHOOK buttonHook = nullptr;
bool tracking = false;

struct AttachRequest {
    HWND window;
    DragCallback notify;
    HWND result = nullptr;
};
std::atomic<AttachRequest*> attachRequest{nullptr};

void appendShellPaths(IDataObject* data, std::vector<wchar_t>& paths) {
    IShellItemArray* items = nullptr;
    if (FAILED(SHCreateShellItemArrayFromDataObject(data, IID_PPV_ARGS(&items)))) return;
    DWORD count = 0;
    items->GetCount(&count);
    for (DWORD index = 0; index < count; ++index) {
        IShellItem* item = nullptr;
        if (FAILED(items->GetItemAt(index, &item))) continue;
        PWSTR name = nullptr;
        if (SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH, &name))) {
            paths.insert(paths.end(), name, name + wcslen(name) + 1);
            CoTaskMemFree(name);
        }
        item->Release();
    }
    items->Release();
}

class FileDropTarget final : public IDropTarget {
    HWND host;
    DragCallback notify;
    std::atomic<ULONG> references{1};
    bool hasFiles = false;
    POINTL lastPoint{};

    bool accepts(POINTL screen) const {
        POINT point{screen.x, screen.y};
        ScreenToClient(host, &point);
        const std::lock_guard lock(layoutMutex);
        for (const auto& zone : zones) {
            if (PtInRect(&zone, point)) return true;
        }
        return false;
    }

    void emit(DragEvent kind, POINTL screen, wchar_t* paths = nullptr, UINT bytes = 0) {
        POINT client{screen.x, screen.y};
        ScreenToClient(host, &client);
        notify(kind, client.x, client.y, paths, bytes);
    }

public:
    FileDropTarget(HWND host, DragCallback notify)
        : host(host), notify(notify) {}

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** result) override {
        if (id != IID_IUnknown && id != IID_IDropTarget) {
            *result = nullptr;
            return E_NOINTERFACE;
        }
        *result = static_cast<IDropTarget*>(this);
        AddRef();
        return S_OK;
    }

    ULONG STDMETHODCALLTYPE AddRef() override { return ++references; }
    ULONG STDMETHODCALLTYPE Release() override {
        const ULONG remaining = --references;
        if (!remaining) delete this;
        return remaining;
    }

    HRESULT STDMETHODCALLTYPE DragEnter(IDataObject* data, DWORD, POINTL point, DWORD* effect) override {
        tracking = true;
        FORMATETC format = fileFormat;
        static const CLIPFORMAT shellItems = RegisterClipboardFormatW(CFSTR_SHELLIDLIST);
        FORMATETC shellFormat{shellItems, nullptr, DVASPECT_CONTENT, -1, TYMED_HGLOBAL};
        hasFiles = data->QueryGetData(&format) == S_OK || data->QueryGetData(&shellFormat) == S_OK;
        if (!hasFiles) {
            // Hand text and other ordinary browser drags back to WebView2.
            tracking = false;
            ShowWindow(host, SW_HIDE);
        }
        *effect &= hasFiles && accepts(point) ? DROPEFFECT_COPY : DROPEFFECT_NONE;
        lastPoint = point;
        if (hasFiles) emit(Over, point);
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE DragOver(DWORD, POINTL point, DWORD* effect) override {
        *effect &= hasFiles && accepts(point) ? DROPEFFECT_COPY : DROPEFFECT_NONE;
        if (hasFiles && (point.x != lastPoint.x || point.y != lastPoint.y)) emit(Over, point);
        lastPoint = point;
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE DragLeave() override {
        if (hasFiles) emit(Leave, lastPoint);
        hasFiles = false;
        tracking = false;
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE Drop(IDataObject* data, DWORD, POINTL point, DWORD* effect) override {
        const bool accept = hasFiles && accepts(point) && (*effect & DROPEFFECT_COPY);
        tracking = false;
        hasFiles = false;
        *effect = DROPEFFECT_NONE;
        if (!accept) {
            emit(Leave, point);
            return S_OK;
        }

        std::vector<wchar_t> paths;
        FORMATETC format = fileFormat;
        STGMEDIUM medium{};
        if (SUCCEEDED(data->GetData(&format, &medium))) {
            HDROP handle = reinterpret_cast<HDROP>(medium.hGlobal);
            const UINT count = DragQueryFileW(handle, 0xffffffff, nullptr, 0);
            for (UINT index = 0; index < count; ++index) {
                const UINT length = DragQueryFileW(handle, index, nullptr, 0);
                if (!length) continue;
                const size_t offset = paths.size();
                paths.resize(offset + length + 1);
                if (DragQueryFileW(handle, index, paths.data() + offset, length + 1) != length) {
                    paths.resize(offset);
                }
            }
            ReleaseStgMedium(&medium);
        }
        if (paths.empty()) appendShellPaths(data, paths);
        const auto bytes = static_cast<UINT>(paths.size() * sizeof(wchar_t));
        auto* buffer = bytes ? static_cast<wchar_t*>(CoTaskMemAlloc(bytes)) : nullptr;
        if (buffer) {
            std::memcpy(buffer, paths.data(), bytes);
            *effect = DROPEFFECT_COPY;
        }
        emit(DragEvent::Drop, point, buffer, buffer ? bytes : 0);
        return S_OK;
    }
};

LRESULT CALLBACK overlayWindowProc(HWND hwnd, UINT message, WPARAM wParam, LPARAM lParam) {
    if (message == WM_TIMER) {
        // Let OLE deliver Drop before restoring normal pointer input.
        if (!tracking && !(GetAsyncKeyState(VK_LBUTTON) & 0x8000) && !(GetAsyncKeyState(VK_RBUTTON) & 0x8000)) {
            KillTimer(hwnd, 1);
            ShowWindow(hwnd, SW_HIDE);
        }
        return 0;
    }
    if (message == WM_NCDESTROY) {
        if (buttonHook) UnhookWindowsHookEx(buttonHook);
        buttonHook = nullptr;
        overlay = nullptr;
        if (GetWindowLongPtrW(hwnd, GWLP_USERDATA)) {
            RevokeDragDrop(hwnd);
            OleUninitialize();
        }
    }
    return DefWindowProcW(hwnd, message, wParam, lParam);
}

LRESULT CALLBACK onMouseButton(int code, WPARAM message, LPARAM lParam) {
    // Arm before the source receives button-down. Waiting for the WebView's
    // dragenter leaves a race when the user releases immediately after entry.
    if (code == HC_ACTION && (message == WM_LBUTTONDOWN || message == WM_RBUTTONDOWN) && overlay) {
        HWND owner = GetWindow(overlay, GW_OWNER);
        const POINT point = reinterpret_cast<const MSLLHOOKSTRUCT*>(lParam)->pt;
        HWND root = GetAncestor(WindowFromPoint(point), GA_ROOT);
        if (root == owner || root == overlay) {
            ShowWindow(overlay, SW_HIDE);
        } else if (IsWindowVisible(owner) && !IsIconic(owner)) {
            RECT bounds{};
            POINT origin{};
            if (GetClientRect(owner, &bounds) && ClientToScreen(owner, &origin)) {
                // Place directly above the owner, preserving other apps' stacking order.
                HWND above = GetWindow(owner, GW_HWNDPREV);
                UINT flags = SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER;
                if (above == overlay) flags |= SWP_NOZORDER;
                if (SetTimer(overlay, 1, 100, nullptr)) {
                    SetWindowPos(overlay, above, origin.x, origin.y, bounds.right, bounds.bottom, flags);
                }
            }
        }
    }
    return CallNextHookEx(nullptr, code, message, lParam);
}

HWND createOverlay(HWND owner, DragCallback notify) {
    HMODULE instance = nullptr;
    if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
        reinterpret_cast<LPCWSTR>(&onMouseButton), &instance)) return nullptr;
    WNDCLASSW windowClass{};
    windowClass.lpfnWndProc = overlayWindowProc;
    windowClass.hInstance = instance;
    windowClass.hbrBackground = reinterpret_cast<HBRUSH>(GetStockObject(BLACK_BRUSH));
    windowClass.lpszClassName = overlayClass;
    if (!RegisterClassW(&windowClass) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) return nullptr;
    if (FAILED(OleInitialize(nullptr))) return nullptr;

    overlay = CreateWindowExW(WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        overlayClass, L"", WS_POPUP, 0, 0, 0, 0, owner, nullptr, instance, nullptr);
    if (overlay && SetLayeredWindowAttributes(overlay, 0, 1, LWA_ALPHA)) {
        auto* target = new (std::nothrow) FileDropTarget(overlay, notify);
        if (target) {
            const bool registered = SUCCEEDED(RegisterDragDrop(overlay, target));
            target->Release();
            if (registered) {
                SetWindowLongPtrW(overlay, GWLP_USERDATA, 1);
                buttonHook = SetWindowsHookExW(WH_MOUSE_LL, onMouseButton, instance, 0);
                if (buttonHook) return overlay;
                DestroyWindow(overlay);
                return nullptr;
            }
        }
    }
    if (overlay) DestroyWindow(overlay);
    OleUninitialize();
    return nullptr;
}

LRESULT CALLBACK onWindowThread(int code, WPARAM wParam, LPARAM lParam) {
    if (code >= 0) {
        const auto& message = *reinterpret_cast<CWPSTRUCT*>(lParam);
        auto* request = attachRequest.load();
        if (message.message == attachMessage && request && message.hwnd == request->window) {
            request->result = createOverlay(request->window, request->notify);
        }
    }
    return CallNextHookEx(nullptr, code, wParam, lParam);
}
}

extern "C" __declspec(dllexport) HWND subtitle_duck_attach_file_drop(HWND window, DragCallback notify) {
    DWORD process = 0;
    const DWORD thread = GetWindowThreadProcessId(window, &process);
    if (process != GetCurrentProcessId() || !attachMessage || !notify) return nullptr;
    HHOOK hook = SetWindowsHookExW(WH_CALLWNDPROC, onWindowThread, nullptr, thread);
    if (!hook) return 0;
    AttachRequest request{window, notify};
    attachRequest.store(&request);
    // SendMessage is synchronous, so the stack result remains valid in the hook.
    SendMessageW(window, attachMessage, 0, 0);
    attachRequest.store(nullptr);
    UnhookWindowsHookEx(hook);
    return request.result;
}

extern "C" __declspec(dllexport) void subtitle_duck_update_drop_rects(const RECT* rects, UINT count) {
    const std::lock_guard lock(layoutMutex);
    if (count) zones.assign(rects, rects + count);
    else zones.clear();
}

extern "C" __declspec(dllexport) void subtitle_duck_free_drop_paths(void* paths) {
    CoTaskMemFree(paths);
}
