/*
 * Бинарный проверочный тест вендора vrack2-net: все устройства из list.json
 * собираются в сервис со своими живыми TCP-сторонами (ConverterVirtual слушает,
 * ConverterBus подключается, HTTP-сервер отдаёт, WebSocket-пара работает) и
 * переживают остановку/запуск без утечки портов.
 *
 *   node run/run-test.js devices/vrack2-net/tests/load.js
 *
 * Проверяется: разрешение типов, объявленные порты/экшены, стартовые флаги
 * shares, и lifecycle onStop — после stopDevice→startDevice каждый сервер
 * perzbindit свой порт (ConverterVirtual, HTTP, WebSocket), а ConverterBus
 * переподключает провайдера к перезапущенному стенду.
 */

const assert = require('assert');


const PORT_VIRT = 15251;
const PORT_HTTP = 15252;
const PORT_WS = 15253;

function structure() {
    return {
        devices: [
            {
                id: 'CVIRT',
                type: 'vrack2-net.ConverterVirtual',
                options: { host: '127.0.0.1', port: PORT_VIRT, timeout: 0 },
            },
            {
                id: 'BUS',
                type: 'vrack2-net.ConverterBus',
                options: { devices: 2, socket: { host: '127.0.0.1', port: PORT_VIRT }, timeout: 3000 },
            },
            {
                id: 'HTTP',
                type: 'vrack2-net.HTTPStaticServer',
                options: { port: PORT_HTTP, directory: '.' },
            },
            {
                id: 'RX',
                type: 'vrack2-net.TCPObjectReceiver',
                options: { host: '127.0.0.1', port: PORT_WS },
            },
            {
                id: 'TX',
                type: 'vrack2-net.TCPObjectTransmitter',
                options: { host: '127.0.0.1', port: PORT_WS, sendTimeout: 200 },
            },
        ],
        connections: [],
    };
}

async function waitFor(cond, { wait, what, timeout = 30000 }) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
        if (cond()) return;
        await wait(50);
    }
    throw new Error(`timeout waiting for ${what}`);
}

async function run(container, { wait }) {
    for (const id of ['CVIRT', 'BUS', 'HTTP', 'RX', 'TX']) {
        const st = container.getDeviceStatus(id);
        assert.strictEqual(st.state, 'started', `${id}: старт не завершён: ${st.state}`);
    }

    // интерфейс устройств
    const bus = container.getDevice('BUS');
    assert.ok('dev1' in bus.ports.output && 'dev2' in bus.ports.output, 'у ConverterBus нет портов dev1/dev2');
    assert.ok('debug' in bus.actions() && 'set.port' in bus.actions(), 'у ConverterBus нет экшенов debug/set.port');

    const virt = container.getDevice('CVIRT');
    assert.ok('buffer' in virt.ports.input && 'buffer' in virt.ports.output, 'у ConverterVirtual нет пары buffer-портов');

    const http = container.getDevice('HTTP');
    assert.ok('start' in http.ports.input && 'stop' in http.ports.input, 'у HTTPStaticServer нет входов start/stop');

    const tx = container.getDevice('TX');
    const rx = container.getDevice('RX');
    assert.ok('object' in tx.ports.input, 'у TCPObjectTransmitter нет входа object');
    assert.ok('object' in rx.ports.output, 'у TCPObjectReceiver нет выхода object');

    // живые TCP-стороны
    await waitFor(() => virt.shares.online === true, { wait, what: 'ConverterVirtual listens' });
    await waitFor(() => bus.shares.provider.connected === true, { wait, what: 'ConverterBus provider connected' });
    await waitFor(() => http.shares.running === true && http.shares.port === PORT_HTTP, { wait, what: 'HTTPStaticServer running' });
    await waitFor(() => tx.shares.online === true, { wait, what: 'Transmitter connected to Receiver' });
    assert.strictEqual(rx.shares.online, true, 'Receiver не online');

    // у шины без подключённых потребителей все порты помечены false, ошибок нет
    assert.strictEqual(bus.shares.deviceList.dev1, false, 'dev1 без потребителя помечен занят/ошибочно');
    assert.strictEqual(bus.shares.ports[1], false, 'shares.ports[1] не помечен несуществующим');

    for (const id of ['CVIRT', 'BUS', 'HTTP', 'RX', 'TX']) {
        const st = container.getDeviceStatus(id);
        assert.strictEqual(st.errorCount, 0, `${id}: ошибки старта: ${st.lastError && st.lastError.data}`);
    }

    // ——— lifecycle: stop/start каждого сервера, порт должен освобождаться и perzbind-иться
    for (const id of ['CVIRT', 'HTTP', 'RX', 'TX']) {
        await container.stopDevice(id);
        const st = container.getDeviceStatus(id);
        assert.strictEqual(st.state, 'stopped', `${id}: не остановлено`);
        await container.startDevice(id);
    }

    await waitFor(() => virt.shares.online === true, { wait, what: 'ConverterVirtual rebind after restart' });
    await waitFor(() => http.shares.running === true, { wait, what: 'HTTP rebind after restart' });
    await waitFor(() => rx.shares.online === true, { wait, what: 'Receiver online after restart' });
    await waitFor(() => tx.shares.online === true, { wait, what: 'Transmitter reconnected after restart' });
    // шина переподключает провайдера к перезапущенному конвертеру (ретрай ~3 с)
    await waitFor(() => bus.shares.provider.connected === true, { wait, what: 'ConverterBus provider reconnected', timeout: 40000 });
}

module.exports = { structure, run };
module.exports.timeout = 60000;
