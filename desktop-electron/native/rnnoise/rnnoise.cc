// rnnoise.cc — wrapper N-API mínimo do RNNoise (STUB).
//
// Decisão documentada (docs/finfo-voz-captura-nativas.md, Fase 0): o addon
// NÃO é construído agora. Este arquivo compila SEM a biblioteca vendada e
// só informa indisponibilidade — o loader (index.js) degrada para o
// processamento do WebRTC. Para terminar, vendar o rnnoise.c/h do Xiph e
// ligar `rnnoise_create`/`rnnoise_process_frame` aqui (ver README.md).
//
// Usa N-API puro (node_api.h), sem node-addon-api, para não puxar
// dependência nova só para o stub.
#include <node_api.h>

static napi_value IsAvailable(napi_env env, napi_callback_info /*info*/) {
  napi_value result;
  napi_get_boolean(env, false, &result);
  return result;
}

static napi_value GetInfo(napi_env env, napi_callback_info /*info*/) {
  napi_value obj, available, reason;
  napi_create_object(env, &obj);
  napi_get_boolean(env, false, &available);
  napi_create_string_utf8(
      env,
      "RNNoise não construído: biblioteca não vendada (ver README.md)",
      NAPI_AUTO_LENGTH, &reason);
  napi_set_named_property(env, obj, "available", available);
  napi_set_named_property(env, obj, "reason", reason);
  return obj;
}

static napi_value ProcessFrame(napi_env env, napi_callback_info /*info*/) {
  napi_value code, message, err;
  napi_create_string_utf8(env, "RNNOISE_UNAVAILABLE", NAPI_AUTO_LENGTH,
                          &code);
  napi_create_string_utf8(
      env,
      "RNNoise não construído: biblioteca não vendada (ver README.md)",
      NAPI_AUTO_LENGTH, &message);
  napi_create_error(env, code, message, &err);
  napi_throw(env, err);
  napi_get_undefined(env, &err);
  return err;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
      {"isAvailable", nullptr, IsAvailable, nullptr, nullptr, nullptr,
       napi_default, nullptr},
      {"getInfo", nullptr, GetInfo, nullptr, nullptr, nullptr, napi_default,
       nullptr},
      {"processFrame", nullptr, ProcessFrame, nullptr, nullptr, nullptr,
       napi_default, nullptr},
  };
  napi_define_properties(env, exports, 3, props);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
