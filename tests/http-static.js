/*
 * Бинарный тест HTTPStaticServer: раздача статики, content-type, защита от
 * выхода за директорию, отсечение query-строки, управление входами start/stop.
 *
 *   node run/run-test.js devices/vrack2-net/tests/http-static.js
 *
 * Каталог — корень вендора (package.json/README в нём заведомо есть).
 */

const assert = require('assert');
const path = require('path');
const net = require('net');

module.exports.timeout = 60000;

const PORT = 15242;

function structure() {
    return {
        devices: [
            {
                id: 'HTTP',
                type: 'vrack2-net.HTTPStaticServer',
                options: { port: PORT, directory: path.join(__dirname, '..') },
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

/**
 * «Грязный» HTTP-запрос нетронутой строкой пути — fetch нормализует «..»,
 * а сырой сокет приносит его серверу как есть.
 */
function rawRequest(rawPath) {
    return new Promise((resolve, reject) => {
        const sock = net.connect(PORT, '127.0.0.1');
        let data = '';
        sock.on('data', (chunk) => {
            data += chunk.toString();
            if (data.includes('\r\n\r\n') || data.length > 512) {
                sock.destroy();
                resolve(data);
            }
        });
        sock.on('close', () => resolve(data));
        sock.on('error', reject);
        sock.write(`GET ${rawPath} HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n`);
    });
}

async function run(container, { wait }) {
    const dev = container.getDevice('HTTP');
    const base = `http://127.0.0.1:${PORT}`;

    await waitFor(() => dev.shares.running === true, { wait, what: 'server running (runAtStart)' });
    assert.strictEqual(dev.shares.port, PORT, 'shares.port не выставлен');

    // существующий файл + content-type по расширению
    const res = await fetch(`${base}/package.json`);
    assert.strictEqual(res.status, 200, 'package.json не отдаётся');
    assert.ok((res.headers.get('content-type') || '').includes('application/json'),
        `content-type для .json неверный: ${res.headers.get('content-type')}`);
    const body = await res.json();
    assert.strictEqual(body.name, 'vrack2-net', 'отдали не тот package.json');

    // cache-buster query — не часть пути файла
    const resQ = await fetch(`${base}/package.json?cb=20261120`);
    assert.strictEqual(resQ.status, 200, 'query-строка ломает раздачу файла');

    // отсутствующий файл
    const res404 = await fetch(`${base}/no-such-file.txt`);
    assert.strictEqual(res404.status, 404, 'несуществующий файл отдался не 404');

    // сырой «/../» — выход за пределы директории: 403, а не чтение соседних каталогов
    const raw = await rawRequest('/..');
    assert.ok(raw.startsWith('HTTP/1.1 403'), `traversal-запрос вернул не 403: ${raw.split('\r\n')[0]}`);

    // счётчик запросов накоплен
    assert.ok(dev.shares.requests >= 4, `requests слишком мал: ${dev.shares.requests}`);

    // вход stop — полная остановка и сброс, вход start — повторный bind порта
    dev.ports.input.stop.push(1);
    await waitFor(() => dev.shares.running === false, { wait, what: 'input stop -> running false' });
    assert.strictEqual(dev.shares.requests, 0, 'stop не сбросил счётчик запросов');

    const resDead = await fetch(`${base}/package.json`).catch(() => null);
    assert.ok(resDead === null || resDead.status >= 500, 'после stop сервер всё ещё раздаёт');

    dev.ports.input.start.push(1);
    await waitFor(() => dev.shares.running === true, { wait, what: 'input start -> running true' });
    const resAgain = await fetch(`${base}/package.json`);
    assert.strictEqual(resAgain.status, 200, 'после start сервер не раздаёт');
    assert.strictEqual(dev.shares.requests, 1, 'после сброса requests насчитался некорректно');

    const st = container.getDeviceStatus('HTTP');
    assert.strictEqual(st.errorCount, 0, `HTTPStaticServer: ошибки: ${st.lastError && st.lastError.data}`);
}

module.exports = { structure, run };
