#include "LocalFileDropBridge.cpp"
#include <cassert>
#include <string>

// Exercise the target with a real Shell IDataObject, without moving the user's
// pointer. Deliver DragEnter and Drop back-to-back, with no renderer message.
int wmain(int argc, wchar_t** argv) {
    assert(argc == 3);
    HWND owner = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, L"STATIC", L"",
        WS_POPUP, -10000, -10000, 300, 200, nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
    assert(owner);
    ShowWindow(owner, SW_SHOWNOACTIVATE);
    static std::vector<std::wstring> received;
    auto receive = [](int kind, LONG, LONG, wchar_t* paths, UINT bytes) {
        if (kind != Drop) return;
        for (const wchar_t* p = paths; paths && p < paths + bytes / sizeof(wchar_t); p += wcslen(p) + 1) {
            received.emplace_back(p);
        }
        subtitle_duck_free_drop_paths(paths);
    };
    HWND host = subtitle_duck_attach_file_drop(owner, receive);
    assert(host);
    const RECT rect{10, 10, 100, 100};
    subtitle_duck_update_drop_rects(&rect, 1);
    MSLLHOOKSTRUCT press{};
    press.pt = {-20000, -20000};
    onMouseButton(HC_ACTION, WM_LBUTTONDOWN, reinterpret_cast<LPARAM>(&press));
    assert(IsWindowVisible(host));

    PIDLIST_ABSOLUTE ids[2]{};
    assert(SUCCEEDED(SHParseDisplayName(argv[1], nullptr, &ids[0], 0, nullptr)));
    assert(SUCCEEDED(SHParseDisplayName(argv[2], nullptr, &ids[1], 0, nullptr)));
    IShellItemArray* items = nullptr;
    PCIDLIST_ABSOLUTE selection[] = {ids[0], ids[1]};
    assert(SUCCEEDED(SHCreateShellItemArrayFromIDLists(2, selection, &items)));
    IDataObject* data = nullptr;
    assert(SUCCEEDED(items->BindToHandler(nullptr, BHID_DataObject, IID_PPV_ARGS(&data))));
    POINT inside{20, 20}, outside{100, 20};
    ClientToScreen(host, &inside);
    ClientToScreen(host, &outside);
    FileDropTarget target(host, receive);
    DWORD effect = DROPEFFECT_COPY;
    target.DragEnter(data, MK_LBUTTON, {outside.x, outside.y}, &effect);
    assert(effect == DROPEFFECT_NONE);
    effect = DROPEFFECT_COPY;
    target.DragOver(MK_LBUTTON, {inside.x, inside.y}, &effect);
    assert(effect == DROPEFFECT_COPY);
    subtitle_duck_update_drop_rects(nullptr, 0);
    target.Drop(data, 0, {inside.x, inside.y}, &effect);
    assert(effect == DROPEFFECT_NONE && received.empty());

    subtitle_duck_update_drop_rects(&rect, 1);
    effect = DROPEFFECT_COPY;
    target.DragEnter(data, MK_LBUTTON, {inside.x, inside.y}, &effect);
    target.Drop(data, 0, {inside.x, inside.y}, &effect);
    assert(effect == DROPEFFECT_COPY);
    assert((received == std::vector<std::wstring>{argv[1], argv[2]}));
    data->Release();
    items->Release();
    for (auto* id : ids) CoTaskMemFree(id);
    DestroyWindow(owner);
    return 0;
}
