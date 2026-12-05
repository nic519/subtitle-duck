#include <windows.h>
#include <shellapi.h>
#include <string>

// Electrobun starts its own runtime. Pass the URI through the child environment.
int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
    int argc = 0;
    wchar_t** argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    if (!argv) return 1;
    bool valid = argc == 2 && _wcsnicmp(argv[1], L"subtitle-duck://", 16) == 0
        && SetEnvironmentVariableW(L"SUBTITLE_DUCK_SHORTCUT", argv[1]);
    LocalFree(argv);
    if (!valid) return 1;

    wchar_t executable[32768];
    DWORD length = GetModuleFileNameW(nullptr, executable, 32768);
    if (!length || length >= 32768) return 1;
    std::wstring directory(executable, length);
    directory.resize(directory.find_last_of(L'\\'));
    std::wstring launcher = directory + L"\\launcher.exe";

    STARTUPINFOW startup{};
    startup.cb = sizeof(startup);
    PROCESS_INFORMATION child{};
    if (!CreateProcessW(launcher.c_str(), nullptr, nullptr, nullptr, FALSE,
                        0, nullptr, directory.c_str(), &startup, &child)) return 1;
    CloseHandle(child.hThread);
    CloseHandle(child.hProcess);
    return 0;
}
