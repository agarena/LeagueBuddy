#ifndef PROCESS_H
#define PROCESS_H

#include <napi.h>

Napi::Value NativeGetPidsByName(const Napi::CallbackInfo& info);
Napi::Value NativeGetProcessCommandLine(const Napi::CallbackInfo& info);
void InitProcess(Napi::Env env, Napi::Object exports);

#endif // PROCESS_H
