const http = require('node:http');
const { once } = require('node:events');
const { after } = require('node:test');

async function server(handler) {
    const instance = http.createServer(handler);
    instance.listen(0, '127.0.0.1');
    await once(instance, 'listening');
    after(() => {
        if (!instance.listening) return;
        instance.close();
        instance.closeAllConnections();
    });
    return { instance, url: `http://127.0.0.1:${instance.address().port}` };
}

module.exports = { server };
