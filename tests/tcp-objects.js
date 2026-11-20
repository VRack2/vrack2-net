/*
 * Бинарный тест пары TCPObjectTransmitter -> TCPObjectReceiver (WebSocket):
 * объекты из входа object упаковываются в пакеты {_pkgIndex, objects},
 * принимаются, подтверждаются и уходят на выход object приёмника; отдельным
 * проверком — приём от произвольного внешнего ws-клиента с ack.
 *
 *   node run/run-test.js devices/vrack2-net/tests/tcp-objects.js
 *
 * Проверяется: сквозная доставка и порядок объектов, ack-механизм _pkgIndex
 * (sended растёт только после подтверждения, noSended возвращается в 0),
 * приём от внешнего клиента, ошибки отсутсвуют.
 */

const assert = require('assert');
const WebSocket = require('ws');

module.exports.timeout = 60000;

const PORT = 15243;

function structure() {
    return {
        devices: [
            {
                id: 'RX',
                type: 'vrack2-net.TCPObjectReceiver',
                options: { host: '127.0.0.1', port: PORT },
            },
            {
                id: 'TX',
                type: 'vrack2-net.TCPObjectTransmitter',
                options: { host: '127.0.0.1', port: PORT, sendTimeout: 200, queueTimeout: 5000 },
            },
            { id: 'S', type: 'vrack2-test.Sink', options: { inputs: 1, limit: 50 } },
        ],
        connections: ['RX.object -> S.in1'],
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
    const tx = container.getDevice('TX');
    const rx = container.getDevice('RX');

    await waitFor(() => tx.shares.online === true, { wait, what: 'Transmitter connected' });

    // ——— сквозной путь: push во вход передатчика => объект на выходе приёмника
    tx.ports.input.object.push({ n: 1, tag: 'a' });
    tx.ports.input.object.push({ n: 2, tag: 'b' });

    await waitFor(() => rx.shares.received === 2, { wait, what: 'receiver delivered both objects' });
    await waitFor(() => tx.shares.sended === 2 && tx.shares.noSended === 0, { wait, what: 'transmitter got acks' });

    // Sink сериализует объекты в shares.values (inspect-строки) — проверяем
    // количество, порядок и что это именно те объекты, а не мусор
    const sink = container.getDevice('S');
    const values = sink.shares.values.in1.map(String);
    assert.strictEqual(values.length, 2, `на выходе RX оказалось не 2 объекта: ${JSON.stringify(values)}`);
    assert.ok(values[0].includes("n: 1") && values[0].includes("tag: 'a'"),
        `первый объект на выходе RX не тот: ${values[0]}`);
    assert.ok(values[1].includes("n: 2") && values[1].includes("tag: 'b'"),
        `второй объект на выходе RX не тот: ${values[1]}`);

    // ——— внешний клиент: свой пакет с _pkgIndex, ждём ровно его ack
    const client = new WebSocket(`ws://127.0.0.1:${PORT}/`);

    const ack = await new Promise((resolve, reject) => {
        client.on('open', () => client.send(JSON.stringify({ _pkgIndex: 77, objects: [{ ext: true }] })));
        client.on('message', (data) => {
            try {
                resolve(JSON.parse(data.toString()));
            } catch (e) {
                reject(new Error(`ack не JSON: ${e}`));
            }
        });
        client.on('error', reject);
        setTimeout(() => reject(new Error('ack не пришёл за 10 с')), 10000);
    });

    assert.deepStrictEqual(ack, { _pkgIndex: 77 }, `ack пакета неверен: ${JSON.stringify(ack)}`);
    await waitFor(() => rx.shares.received === 3, { wait, what: 'external object delivered to RX' });

    client.close();
    await wait(200);

    for (const id of ['TX', 'RX', 'S']) {
        const st = container.getDeviceStatus(id);
        assert.strictEqual(st.errorCount, 0, `${id}: ошибки: ${st.lastError && st.lastError.data}`);
    }
}

module.exports = { structure, run };
