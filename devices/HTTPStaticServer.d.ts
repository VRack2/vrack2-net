import { Device } from "vrack2-core";
export default class StaticServer extends Device {
    private server;
    description(): string;
    checkOptions(): {
        port: import("vrack2-core/lib/validator/types/NumberType").default;
        directory: import("vrack2-core/lib/validator/types/StringType").default;
        index: import("vrack2-core/lib/validator/types/StringType").default;
        runAtStart: import("vrack2-core/lib/validator/types/BooleanType").default;
    };
    inputs(): {
        start: import("vrack2-core").StandardPort;
        stop: import("vrack2-core").StandardPort;
    };
    onRegister(): void;
    onStart(): void;
    inputStart(): void;
    inputStop(): void;
    onStop(): void;
    startServer(): void;
    stopServer(): void;
}
