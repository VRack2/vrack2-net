import { Device } from 'vrack2-core';
declare class TCPObjectReceiver extends Device {
    description(): string;
    checkOptions(): {
        host: import("vrack2-core/lib/validator/types/StringType").default;
        port: import("vrack2-core/lib/validator/types/NumberType").default;
    };
    inputs(): {};
    outputs(): {
        object: import("vrack2-core").StandardPort;
    };
    onRegister(): void;
    private _server;
    private _renderTimer;
    onStart(): void;
    onStop(): void;
    private receiveObjects;
}
export default TCPObjectReceiver;
