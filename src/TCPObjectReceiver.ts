import { readFileSync } from 'node:fs';
import * as path from 'node:path';

import WebSocket from 'ws';
import { Device, Port, Rule } from 'vrack2-core';

interface IncomingPackage {
  _pkgIndex?: number;
  objects?: unknown[];
}

class TCPObjectReceiver extends Device {

  description(): string {
    return readFileSync(path.join(path.dirname(__dirname), 'docs', 'TCPObjectReceiver.md'), 'utf-8');
  }

  checkOptions() {
    return {
      host: Rule.string().default('0.0.0.0').description('интерфейс прослушивания (по умолчанию 0.0.0.0)'),
      port: Rule.number().integer().default(8084).description('порт WebSocket-сервера (по умолчанию 8084)')
    };
  }

  inputs() {
    return {};
  }

  outputs() {
    return {
      object: Port.standard().description('Полученный объект')
    };
  }

  onRegister() {
    this.shares = {
      online: true,
      received: 0
    }
  }

  private _server: WebSocket.Server | null = null;
  private _renderTimer: NodeJS.Timeout | null = null;

  onStart(): void {
    const server = new WebSocket.Server({
      host: this.options.host,
      port: this.options.port
    });
    this._server = server;

    // online = фактическое состояние listen, а не константа: после restart
    // (и после EADDRINUSE) flag обязан пересчитываться событиями сервера
    server.on('listening', () => {
      if (this._server !== server) return
      this.shares.online = true;
      this.render();
    });

    server.on('close', () => {
      if (this._server !== server) return
      this.shares.online = false;
      this.render();
    });

    server.on('connection', (ws: WebSocket) => {
      ws.on('message', (data: WebSocket.RawData) => {
        let message: unknown;
        try {
          message = JSON.parse(data.toString());
        } catch (e) {
          this.error('Invalid JSON', e as Error);
          return;
        }

        this.receiveObjects(ws, message);
      });
    });

    server.on('error', (error: Error) => {
      this.terminate(error, 'process');
    });

    this._renderTimer = setInterval(() => { this.render(); }, 5000);
  }

  onStop(): void {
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

  private receiveObjects(ws: WebSocket, rawMessage: unknown): void {
    if (!rawMessage || typeof rawMessage !== 'object') return;

    const message = rawMessage as IncomingPackage;

    if (typeof message._pkgIndex !== 'number') return;
    if (!Array.isArray(message.objects) || message.objects.length === 0) return;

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

export default TCPObjectReceiver;