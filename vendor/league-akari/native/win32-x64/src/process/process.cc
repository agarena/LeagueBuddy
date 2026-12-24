#include "process.h"

#include <windows.h>
#include <winternl.h>
#include <tlhelp32.h>

#include <cwchar>
#include <string>
#include <vector>

namespace {

typedef LONG NTSTATUS;
typedef NTSTATUS(NTAPI* NtQueryInformationProcessFn)(HANDLE, ULONG, PVOID, ULONG, PULONG);

constexpr ULONG kProcessCommandLineInformation = 60;
constexpr NTSTATUS kStatusInfoLengthMismatch = static_cast<NTSTATUS>(0xC0000004L);

std::wstring Utf8ToWide(const std::string& input) {
  if (input.empty()) return std::wstring();
  int len = MultiByteToWideChar(CP_UTF8, 0, input.c_str(), static_cast<int>(input.size()), nullptr, 0);
  if (len <= 0) return std::wstring();
  std::wstring out(static_cast<size_t>(len), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, input.c_str(), static_cast<int>(input.size()), &out[0], len);
  return out;
}

std::string WideToUtf8(const std::wstring& input) {
  if (input.empty()) return std::string();
  int len = WideCharToMultiByte(CP_UTF8, 0, input.c_str(), static_cast<int>(input.size()), nullptr, 0, nullptr, nullptr);
  if (len <= 0) return std::string();
  std::string out(static_cast<size_t>(len), '\0');
  WideCharToMultiByte(CP_UTF8, 0, input.c_str(), static_cast<int>(input.size()), &out[0], len, nullptr, nullptr);
  return out;
}

std::string QueryProcessCommandLine(DWORD pid) {
  if (pid == 0) return std::string();
  HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (process == nullptr) return std::string();

  HMODULE ntdll = GetModuleHandleW(L"ntdll.dll");
  auto query = ntdll
    ? reinterpret_cast<NtQueryInformationProcessFn>(GetProcAddress(ntdll, "NtQueryInformationProcess"))
    : nullptr;
  if (query == nullptr) {
    CloseHandle(process);
    return std::string();
  }

  ULONG needed = 0;
  NTSTATUS status = query(process, kProcessCommandLineInformation, nullptr, 0, &needed);
  if (status != kStatusInfoLengthMismatch && needed == 0) {
    // Older Windows builds may not report the required size on the probe call.
    needed = sizeof(UNICODE_STRING) + 8192;
  }
  if (needed < sizeof(UNICODE_STRING)) needed = sizeof(UNICODE_STRING) + 4096;
  if (needed > 1024 * 1024) needed = 1024 * 1024;

  std::vector<BYTE> buffer(needed);
  ULONG returned = 0;
  status = query(process, kProcessCommandLineInformation, buffer.data(), static_cast<ULONG>(buffer.size()), &returned);
  std::string result;
  if (status >= 0) {
    auto* us = reinterpret_cast<UNICODE_STRING*>(buffer.data());
    if (us->Buffer != nullptr && us->Length > 0) {
      std::wstring wide(us->Buffer, static_cast<size_t>(us->Length) / sizeof(wchar_t));
      result = WideToUtf8(wide);
    }
  }
  CloseHandle(process);
  return result;
}

}  // namespace

Napi::Value NativeGetPidsByName(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Array out = Napi::Array::New(env);
  if (info.Length() < 1 || !info[0].IsString()) return out;

  std::wstring target = Utf8ToWide(info[0].As<Napi::String>().Utf8Value());
  if (target.empty()) return out;

  HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (snapshot == INVALID_HANDLE_VALUE) return out;

  PROCESSENTRY32W entry;
  entry.dwSize = sizeof(PROCESSENTRY32W);
  uint32_t index = 0;
  if (Process32FirstW(snapshot, &entry)) {
    do {
      if (_wcsicmp(entry.szExeFile, target.c_str()) == 0) {
        out.Set(index++, Napi::Number::New(env, static_cast<double>(entry.th32ProcessID)));
      }
    } while (Process32NextW(snapshot, &entry));
  }
  CloseHandle(snapshot);
  return out;
}

Napi::Value NativeGetProcessCommandLine(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  DWORD pid = 0;
  if (info.Length() > 0 && info[0].IsNumber()) {
    double value = info[0].As<Napi::Number>().DoubleValue();
    if (value > 0 && value <= 4294967295.0) pid = static_cast<DWORD>(value);
  }
  if (pid == 0) return Napi::String::New(env, "");
  return Napi::String::New(env, QueryProcessCommandLine(pid));
}

void InitProcess(Napi::Env env, Napi::Object exports) {
  exports.Set("getPidsByName", Napi::Function::New(env, NativeGetPidsByName));
  exports.Set("getCommandLine", Napi::Function::New(env, NativeGetProcessCommandLine));
}
