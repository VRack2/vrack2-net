import { Device, BasicPort, BasicType, MetricOne } from 'vrack2-core';
/**
 * ConverterVirtual — TCP-сервер, превращающий одно входящее соединение в пару
 * буферных портов сервиса.
 *
 * В отличие от `TCPProvider` (и `ConverterBus`), который подключается **наружу**,
 * это устройство **принимает** соединение: снаружи к нему стучится клиент
 * (Modbus-мастер, эмулятор шины, другой сервис), а внутри сервиса байты текут
 * через обычные порты `buffer`.
 *
 * Одновременно обслуживается один клиент: при новом подключении предыдущий
 * закрывается.
 */
declare class ConverterVirtual extends Device {
    description(): string;
    checkOptions(): {
        [key: string]: BasicType;
    };
    inputs(): {
        [key: string]: BasicPort;
    };
    outputs(): {
        [key: string]: BasicPort;
    };
    metrics(): {
        [key: string]: MetricOne;
    };
    onRegister(): void;
    private _server;
    private _client;
    onStart(): void;
    onStop(): void;
    /**
     * Буфер из сервиса — клиенту
     */
    inputBuffer(data: Buffer): void;
    private createServer;
    /**
     * Новое соединение клиента. Обслуживается один клиент — предыдущий закрываем.
     */
    private onClient;
    /**
     * Закрывает соединение и снимает флаг connected (только если это всё ещё тот же сокет)
     */
    private closeClient;
    private dropClient;
}
export default ConverterVirtual;
