import * as net from 'node:net';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

import { Device, Port, Rule, BasicPort, BasicType, ErrorManager, Metric, MetricOne } from 'vrack2-core';

ErrorManager.register(
  'ConverterVirtual',
  'V2NET_VIRTUAL_SERVER_ERROR',
  'TCP server error — listening socket is broken, the converter stays offline',
  {
    port: Rule.number().description('Listening port'),
    code: Rule.string().description('Socket error code'),
  }
);

ErrorManager.register(
  'ConverterVirtual',
  'V2NET_VIRTUAL_CLIENT_TIMEOUT',
  'TCP client disconnected by inactivity timeout',
  {
    timeout: Rule.number().description('Inactivity timeout in ms'),
  }
);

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
class ConverterVirtual extends Device {

  description(): string {
    return readFileSync(path.join(path.dirname(__dirname), 'docs', 'ConverterVirtual.md'), 'utf-8');
  }

  checkOptions(): { [key: string]: BasicType } {
    return {
      host: Rule.string().default('0.0.0.0').description('Интерфейс прослушивания'),
      port: Rule.number().integer().required().default(4001).min(1).max(65535)
        .description('Порт TCP-сервера').example(4001),
      timeout: Rule.number().integer().default(10000).min(0)
        .description('Таймаут отключения клиента от бездействия в мс (0 — отключен)'),
      debug: Rule.boolean().default(false).description('Логировать события READ/WRITE соединения'),
    };
  }

  inputs(): { [key: string]: BasicPort } {
    return {
      buffer: Port.standard().description('Буфер для отправки клиенту'),
    };
  }

  outputs(): { [key: string]: BasicPort } {
    return {
      buffer: Port.standard().description('Буфер, полученный от клиента'),
    };
  }

  metrics(): { [key: string]: MetricOne } {
    return {
      'net.receive': Metric.one().descriptions('Всего байт получено от клиента'),
      'net.send': Metric.one().descriptions('Всего байт отправлено клиенту'),
      'net.sessions': Metric.one().descriptions('Всего подключений за работу устройства'),
      'net.last.latency': Metric.one().descriptions('Интервал между подключениями, мс'),
    };
  }

  onRegister(): void {
    this.shares = {
      online: false,        // сервер слушает
      connected: false,     // есть активный клиент
      listenError: '',      // текст последней ошибки слушания
      byteReceive: 0,
      byteSend: 0,
      sessions: 0,
      lastConnect: 0,
    };
  }

  private _server: net.Server | null = null;
  private _client: net.Socket | null = null;

  onStart(): void {
    this.createServer();
  }

  onStop(): void {
    this.dropClient(true);
    if (this._server) {
      this._server.close();
      this._server = null;
    }
    this.shares.online = false;
    this.shares.connected = false;
  }

  /**
   * Буфер из сервиса — клиенту
   */
  inputBuffer(data: Buffer): void {
    if (!this._client) {
      if (this.shares.debug) this.event('DROP', { reason: 'no client', bytes: data.length })
      return
    }

    this.shares.byteSend += data.length
    this.metric('net.send', this.shares.byteSend)
    if (this.shares.debug) this.event('WRITE', { bytes: data.length })
    this._client.write(data)
  }

  private createServer(): void {
    const server = net.createServer((client) => this.onClient(client))
    this._server = server

    server.on('listening', () => {
      if (this._server !== server) return // запоздалое событие от уже заменённого сервера
      this.shares.online = true
      this.shares.listenError = ''
      this.terminal('ConverterVirtual listen', { host: this.options.host, port: this.options.port })
      this.render()
    })

    server.on('close', () => {
      // Событие close приходит асинхронно и может доехать уже после restart —
      // тогда оно стёрло бы online нового сервера
      if (this._server !== server) return
      this.shares.online = false
      this.render()
    })

    server.on('error', (error: NodeJS.ErrnoException) => {
      // Порт занят / нет прав — сервер остаётся в shares, устройство не роняем зря
      this.shares.listenError = error.code || error.message
      this.error('Server error', ErrorManager.make('V2NET_VIRTUAL_SERVER_ERROR', {
        port: this.options.port,
        code: error.code || error.message,
      }).add(error))
      this.render()
    })

    server.listen(this.options.port, this.options.host)
  }

  /**
   * Новое соединение клиента. Обслуживается один клиент — предыдущий закрываем.
   */
  private onClient(client: net.Socket): void {
    if (this._client) {
      this.terminal('Replace client', { bytes: this._client.bytesRead })
      this.dropClient()
    }

    this._client = client
    this.shares.sessions++
    this.shares.connected = true

    if (this.options.timeout) client.setTimeout(this.options.timeout)

    const now = Date.now()
    if (this.shares.lastConnect) this.metric('net.last.latency', now - this.shares.lastConnect)
    this.shares.lastConnect = now

    this.terminal('Client connected', {
      address: client.remoteAddress,
      port: client.remotePort,
      sessions: this.shares.sessions,
    })
    this.render()

    client.on('data', (data: Buffer) => {
      this.shares.byteReceive += data.length
      this.metric('net.receive', this.shares.byteReceive)
      if (this.shares.debug) this.event('READ', { bytes: data.length })
      this.ports.output.buffer.push(data)
    })

    client.on('timeout', () => {
      // Бездействие — не ошибка, а штатное расключение: notify + обычный close
      this.notify('Client timeout', { timeout: this.options.timeout, code: 'V2NET_VIRTUAL_CLIENT_TIMEOUT' })
      client.destroy()
    })

    client.on('end', () => this.closeClient(client))
    client.on('close', () => this.closeClient(client))

    client.on('error', (error: Error) => {
      this.error('Client error', error)
      this.closeClient(client)
    })
  }

  /**
   * Закрывает соединение и снимает флаг connected (только если это всё ещё тот же сокет)
   */
  private closeClient(client: net.Socket): void {
    if (this._client !== client) return
    this.dropClient()
    this.terminal('Client disconnected', {
      byteReceive: this.shares.byteReceive,
      byteSend: this.shares.byteSend,
    })
    this.render()
  }

  private dropClient(hard: boolean = false): void {
    if (!this._client) return
    this._client.removeAllListeners()
    if (hard) this._client.destroy(); else this._client.end()
    this._client = null
    this.shares.connected = false
  }
}

export default ConverterVirtual;
