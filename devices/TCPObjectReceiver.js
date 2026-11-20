"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_fs_1 = require("node:fs");
const path = __importStar(require("node:path"));
const ws_1 = __importDefault(require("ws"));
const vrack2_core_1 = require("vrack2-core");
class TCPObjectReceiver extends vrack2_core_1.Device {
    constructor() {
        super(...arguments);
        this._server = null;
        this._renderTimer = null;
    }
    description() {
        return (0, node_fs_1.readFileSync)(path.join(path.dirname(__dirname), 'docs', 'TCPObjectReceiver.md'), 'utf-8');
    }
    checkOptions() {
        return {
            host: vrack2_core_1.Rule.string().default('0.0.0.0').description('интерфейс прослушивания (по умолчанию 0.0.0.0)'),
            port: vrack2_core_1.Rule.number().integer().default(8084).description('порт WebSocket-сервера (по умолчанию 8084)')
        };
    }
    inputs() {
        return {};
    }
    outputs() {
        return {
            object: vrack2_core_1.Port.standard().description('Полученный объект')
        };
    }
    onRegister() {
        this.shares = {
            online: true,
            received: 0
        };
    }
    onStart() {
        const server = new ws_1.default.Server({
            host: this.options.host,
            port: this.options.port
        });
        this._server = server;
        // online = фактическое состояние listen, а не константа: после restart
        // (и после EADDRINUSE) flag обязан пересчитываться событиями сервера
        server.on('listening', () => {
            if (this._server !== server)
                return;
            this.shares.online = true;
            this.render();
        });
        server.on('close', () => {
            if (this._server !== server)
                return;
            this.shares.online = false;
            this.render();
        });
        server.on('connection', (ws) => {
            ws.on('message', (data) => {
                let message;
                try {
                    message = JSON.parse(data.toString());
                }
                catch (e) {
                    this.error('Invalid JSON', e);
                    return;
                }
                this.receiveObjects(ws, message);
            });
        });
        server.on('error', (error) => {
            this.terminate(error, 'process');
        });
        this._renderTimer = setInterval(() => { this.render(); }, 5000);
    }
    onStop() {
        // Закрытие по lifecycle: сервер и render-таймер не должны переживать остановку,
        // иначе порт остаётся занятым и таймер крутится на мёртвом устройстве
        if (this._renderTimer) {
            clearInterval(this._renderTimer);
            this._renderTimer = null;
        }
        if (this._server) {
            this._server.close();
            this._server = null;
        }
        this.shares.online = false;
        this.render();
    }
    receiveObjects(ws, rawMessage) {
        if (!rawMessage || typeof rawMessage !== 'object')
            return;
        const message = rawMessage;
        if (typeof message._pkgIndex !== 'number')
            return;
        if (!Array.isArray(message.objects) || message.objects.length === 0)
            return;
        for (const object of message.objects) {
            this.shares.received++;
            this.ports.output.object.push(object);
        }
        // отправляем подтверждение
        ws.send(JSON.stringify({
            _pkgIndex: message._pkgIndex
        }));
        this.render();
    }
}
exports.default = TCPObjectReceiver;
