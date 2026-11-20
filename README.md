# VRack2 Net

Устройства для организации сетевых сервисов: TCP, HTTP и WebSocket

Все устройства покрыты бинарными тестами (см. раздел «Сборка и тесты»).

## Установка

Клонируем в директорию устройств (по умолчанию /opt/vrack2-service/devices)

```
cd /opt/vrack2-service/devices/
git clone https://github.com/VRack2/vrack2-net.git
```

Устанавливаем зависимости: 

```
cd /opt/vrack2-service/devices/vrack2-net
npm install
```

## Использование

 - [ConverterBus](./docs/ConverterBus.md) - Для работы через преобразователи типа Ethernet <-> (serial,RS485,CAN).
 - [ConverterVirtual](./docs/ConverterVirtual.md) - TCP-сервер: одно входящее соединение как пара буферных портов сервиса (внешний Modbus-мастер, эмулятор шины, тестовый клиент).
 - [TCPObjectTransmitter](./docs/TCPObjectTransmitter.md) - Устройство для надёжной отправки объектов на удалённый `TCPObjectReceiver` через WebSocket-соединение.
 - [TCPObjectReceiver](./docs/TCPObjectReceiver.md) - WebSocket-сервер для приёма объектов от внешних клиентов (например, `TCPObjectTransmitter`).
 - [HTTPStaticServer](./docs/HTTPStaticServer.md) - HTTP-сервер статических файлов (веб-интерфейсы, дашборды, ресурсы без внешних серверов).

### Дополнительно 

 - [vrack2-modbus](https://github.com/VRack2/vrack2-modbus) - Упрощённая работа с устройствами по протоколу Modbus.
 - [vrack2-modbus-rtu](https://github.com/VRack2/vrack2-modbus-rtu) - Набор разных ModbusRTU устройств

## Сборка и тесты

Исходники — TypeScript в `src/`, собранные устройства — в `devices/` (не редактировать руками):

```
npm run build
```

Бинарные тесты (`tests/*.js`) запускаются раннером workspace из его корня; `npm test` в вендоре делает это сам:

```
npm test
# или по одному:
node run/run-test.js devices/vrack2-net/tests/bus-loop.js
```

## Связанные репозитории

- [VRack2](https://github.com/VRack2/vrack2) - фреймворк для автоматизации и управления сервисами
- [VRack2-Service](https://github.com/VRack2/vrack2-service) — запуск сервисов на базе VRack2-Core.
- [VRack2-Core](https://github.com/VRack2/vrack2-core) — фреймворк для событийно-ориентированных сервисов на JavaScript/TypeScript.
- [VGranite](https://github.com/VRack2/VGranite) — сервис для организации туннелей Socket → Serial.
- [VRack2-Remote](https://github.com/VRack2/vrack2-remote) - библиотека для работы с VRack2 API
