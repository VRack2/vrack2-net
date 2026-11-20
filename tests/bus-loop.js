/*
 * Бинарный тест ConverterBus: шина + ConverterVirtual + виртуальный ведомый
 * (vrack2-modbus.ModbusRTUSlave), два мастера UniversalDI на dev1/dev2.
 *
 *   node run/run-test.js devices/vrack2-net/tests/bus-loop.js
 *
 * Проверяется то, что не видно в тестах modbus-устройств: сам механизм шины —
 * поочерёдный обход портов (stats по портам), флаги online по deviceList,
 * состояние провайдера (connected/counter/activePort), экшен debug, и экшен
 * set.port: выключенный порт не опрашивается (счётчик порта стоит, шина не
 * ошибкись), включённый — снова ходит.
 */

const assert = require('assert');

module.exports.timeout = 60000;

const PORT = 15241;

function structure() {
    return {
        devices: [
            {
                id: 'Virt',
                type: 'vrack2-net.ConverterVirtual',
                options: { host: '127.0.0.1', port: PORT, timeout: 0 },
                connections: ['Virt.buffer -> Slave.buffer'],
            },
            {
                id: 'Slave',
                type: 'vrack2-modbus.ModbusRTUSlave',
                options: { address: 1 },
                connections: ['Slave.buffer -> Virt.buffer'],
            },
            {
                id: 'Bus',
                type: 'vrack2-net.ConverterBus',
                options: { devices: 2, socket: { host: '127.0.0.1', port: PORT }, timeout: 3000 },
                connections: [
                    'Bus.dev1 -> UDI1.bus',
                    'Bus.dev2 -> UDI2.bus',
                ],
            },
            {
                id: 'UDI1',
                type: 'vrack2-modbus.UniversalDI',
                options: { address: 1, "сountDI": 8 },
            },
            {
                id: 'UDI2',
                type: 'vrack2-modbus.UniversalDI',
                options: { address: 1, "сountDI": 8 },
            },
        ],
        connections: [],
    };
}

async function waitFor(cond, { wait, what, timeout = 20000 }) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
        if (cond()) return;
        await wait(50);
    }
    throw new Error(`timeout waiting for ${what}`);
}

async function run(container, { wait }) {
    const bus = container.getDevice('Bus');
    const slave = container.getDevice('Slave');
    const udi1 = container.getDevice('UDI1');
    const udi2 = container.getDevice('UDI2');

    await waitFor(() => udi1.shares.online === true && udi2.shares.online === true, { wait, what: 'both masters online' });

    // ——— обход портов: deviceList заполнен, оба порта ходят, провайдер живой
    const d1 = bus.shares.deviceList.dev1;
    const d2 = bus.shares.deviceList.dev2;
    assert.ok(d1 && d2, 'deviceList не заполнен подключёнными портами');
    assert.strictEqual(d1.id, 'UDI1', `dev1 приписан не UDI1: ${d1.id}`);
    assert.strictEqual(d2.id, 'UDI2', `dev2 приписан не UDI2: ${d2.id}`);
    assert.strictEqual(d1.online, true, 'dev1 не online при живом мастере');

    assert.strictEqual(bus.shares.provider.connected, true, 'шина не сообщает о соединении');
    await waitFor(() => bus.shares.provider.counter >= 4, { wait, what: 'provider counter grows' });
    assert.ok(slave.shares.requests >= 4, `стенд обслужил мало запросов: ${slave.shares.requests}`);
    // activePort/progress — состояние «запрос в полёте»; в паузе между циклами
    // шина обязана освобождать порт. Ловим момент между запросами, а не гадаем.
    await waitFor(() => bus.shares.activePort === '' && bus.shares.progress === false,
        { wait, what: 'bus releases the port between cycles' });

    await waitFor(() => d1.stats.success >= 2 && d2.stats.success >= 2, { wait, what: 'both ports accumulate success' });
    assert.strictEqual(d1.stats.errors, 0, `dev1 ошибки: ${d1.stats.errors}`);

    // ——— экшен debug
    await container.deviceAction('Bus', 'debug', { set: true });
    assert.strictEqual(bus.shares.debug, true, 'экшен debug не включился');
    await container.deviceAction('Bus', 'debug', { set: false });
    assert.strictEqual(bus.shares.debug, false, 'экшен debug не выключился');

    // ——— set.port: выключенный порт не опрашивается, шина продолжает жить на втором
    await container.deviceAction('Bus', 'set.port', { port: 'dev1', set: false });
    assert.ok(bus.shares.off.dev1, 'off.dev1 не выставлен');
    assert.strictEqual(d1.online, false, 'при выключении dev1 не переведён в offline');

    // ждём дренажа: ответ «последнего» in-flight запроса dev1 не должен
    // прилететь уже после снятия отсчёта
    await waitFor(() => bus.shares.activePort === '', { wait, what: 'in-flight request drained before measuring frozen port' });
    const s1off = d1.stats.success;
    const s2off = d2.stats.success;
    const reqOff = slave.shares.requests;
    await waitFor(() => d2.stats.success >= s2off + 3, { wait, what: 'dev2 keeps polling while dev1 is off' });
    assert.strictEqual(d1.stats.success, s1off, 'выключенный dev1 продолжал опрашиваться');
    assert.ok(slave.shares.requests > reqOff, 'шина совсем встала, пока один порт выключен');

    // ——— включение обратно: порт снова жив
    await container.deviceAction('Bus', 'set.port', { port: 'dev1', set: true });
    assert.ok(!bus.shares.off.dev1, 'off.dev1 не снят после включения');
    await waitFor(() => d1.stats.success >= s1off + 3 && d1.online === true, { wait, what: 'dev1 polls again after re-enable' });

    for (const id of ['Virt', 'Bus', 'Slave', 'UDI1', 'UDI2']) {
        const st = container.getDeviceStatus(id);
        assert.strictEqual(st.errorCount, 0, `${id}: ошибки: ${st.lastError && st.lastError.data}`);
    }
    assert.strictEqual(slave.shares.crcErrors, 0, 'стенд заругался на CRC');
}

module.exports = { structure, run };
