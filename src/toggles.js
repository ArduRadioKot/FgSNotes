// A switch previews its position without changing the setting underneath it.
// Both the plain track and its optional glass canvas follow the same value.
(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const suppress = new WeakSet();
    window.addEventListener('click', event => {
        // A captured pointer gets a click even after a drag back to the same end.
        // Keyboard activation and the explicit click below have detail zero.
        if (!event.detail || !suppress.delete(event.target)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);

    document.addEventListener('pointerdown', event => {
        const input = event.target;
        if (event.button !== 0 || !event.isPrimary || !(input instanceof HTMLInputElement) ||
            !input.matches('.setting-toggle > input[type="checkbox"]:enabled')) return;
        const host = input.parentElement;
        if (host.classList.contains('is-dragging')) return;
        const { pointerId, clientX, clientY } = event;
        try { input.setPointerCapture(pointerId); } catch { return; }
        suppress.delete(input);
        const start = Number(input.checked);
        // The 50px glass track and the compact CSS switch use different thumb widths.
        const travel = host.querySelector('.glass-control-canvas') ? 17 : 16;
        const listeners = new AbortController();
        const options = { signal: listeners.signal, capture: true };
        let dragged = false, position = start;
        const timer = setTimeout(() => move(0), 100);

        function move(delta) {
            clearTimeout(timer);
            const raw = start + delta / travel;
            const end = Math.max(0, Math.min(1, raw));
            position = reduced.matches ? end : end + .12 * Math.tanh((raw - end) / .6);
            host.classList.add('is-dragging');
            host.style.setProperty('--toggle-position', String(position));
            input.dispatchEvent(new Event('togglemove'));
        }
        function finish(commit) {
            clearTimeout(timer);
            listeners.abort();
            if (input.hasPointerCapture(pointerId)) input.releasePointerCapture(pointerId);
            host.classList.remove('is-dragging');
            host.style.removeProperty('--toggle-position');
            input.dispatchEvent(new Event('togglemove'));
            if (commit && !dragged) return;
            suppress.add(input);
            if (commit && input.isConnected && input.offsetWidth && input.checked !== (position >= .5)) input.click();
        }
        window.addEventListener('pointermove', e => {
            if (pointerId !== e.pointerId) return;
            const delta = e.clientX - clientX;
            if (!dragged && Math.abs(e.clientY - clientY) > 10 && Math.abs(e.clientY - clientY) > Math.abs(delta)) return finish(false);
            if (!dragged && Math.abs(delta) < 4) return;
            dragged = true;
            move(delta);
        }, options);
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            window.addEventListener(type, e => {
                if (pointerId === e.pointerId) finish(type === 'pointerup');
            }, options);
        }
        window.addEventListener('blur', () => finish(false), { signal: listeners.signal });
        window.addEventListener('keydown', e => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            finish(false);
        }, options);
    });
})();
