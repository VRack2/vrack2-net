/*
 * Бинарный тест ConverterVirtual: TCP-клиент снаружи <-> буферные порты внутри.
 * Стенд — vrack2-modbus.ModbusRTUSlave за Virt: клиент шлёт кадр Modbus 0x02,
 * получает валидный ответ, и всё это проходит через пару buffer-портов.
 *
 *   node run/run-test.js devices/vrack2-net/tests/converter-virtual.js
 *
 * Проверяется: прослушивание и приём клиента, прозрачность pipe в обе стороны
 * (байты не мутируются), счётчики sessions/receive/send, корректный offline
 * после отключения клиента, отсутствие ошибок по CRC.
 */

const assert = require('assert');
const net = require('net');

const { ModbusRTU } = require('../../vrack2-modbus/devices/classes/ModbusRTU');

const PORT = 15244;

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
    const virt = container.getDevice('Virt');
    const slave = container.getDevice('Slave');

    await waitFor(() => virt.shares.online === true, { wait, what: 'server listens' });

    const sock = net.connect(PORT, '127.0.0.1');
    let received = Buffer.alloc(0);
    sock.on('data', (data) => { received = Buffer.concat([received, data]); });

    await waitFor(() => virt.shares.connected === true, { wait, what: 'client accepted' });
    assert.strictEqual(virt.shares.sessions, 1, 'sessions не досчитался подключения');

    // запрос чтения 8 дискретных входов у адреса 1
    const request = ModbusRTU.makeRequest(1, 0x02, 0x00, 8);
    sock.write(request);

    await waitFor(() => received.length >= 6, { wait, what: 'modbus response arrives at the raw client' });
    const frame = received.subarray(0, 6);
    assert.ok(ModbusRTU.verifyCRC(frame), 'ответ стенда не прошёл проверку CRC по дороге через Virt');
    const parsed = ModbusRTU.parseResponse(frame);
    assert.strictEqual(parsed.functionCode, 0x02, 'код функции ответа не совпал');
    assert.strictEqual(parsed.data.readUInt8(0), 0, 'ожидались все нулевые дискреты');

    assert.strictEqual(slave.shares.requests, 1, 'стенд не обслужил запрос');
    assert.strictEqual(slave.shares.crcErrors, 0, 'CRC-ошибок быть не должно');
    assert.strictEqual(virt.shares.byteReceive, request.length, 'byteReceive не совпал с отправленным');
    assert.strictEqual(virt.shares.byteSend, 6, 'byteSend не совпал с ответом');

    // разрыв клиента — не ошибка, а штатное состояние
    sock.end();
    await waitFor(() => virt.shares.connected === false, { wait, what: 'client gone -> connected false' });

    for (const id of ['Virt', 'Slave']) {
        const st = container.getDeviceStatus(id);
        assert.strictEqual(st.errorCount, 0, `${id}: ошибки: ${st.lastError && st.lastError.data}`);
    }
}

module.exports = { structure, run };
module.exports.timeout = 60000;
