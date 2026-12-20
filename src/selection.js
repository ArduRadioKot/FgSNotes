// A single gesture for the editor, settings and dynamically mounted plugin tabs.
// The real control still owns clicks, keyboard navigation and persisted state.
(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const selected = '[aria-pressed=true], [aria-selected=true], [aria-checked=true], label:has(input:checked)';
    const measure = button => ({
        button, width: button.offsetWidth, height: button.offsetHeight,
        x: button.offsetLeft + button.offsetWidth / 2, y: button.offsetTop + button.offsetHeight / 2
    });
    const mix = (a, b, t) => a + (b - a) * t;
    function axis(items, key) {
        const points = [...new Set(items.map(item => item[key]))].sort((a, b) => a - b);
        return (value, elastic) => {
            const clamped = Math.max(points[0], Math.min(points.at(-1), value));
            return elastic && points.length > 1 ? clamped + 7 * Math.tanh((value - clamped) / 35) : clamped;
        };
    }

    let held = false, settle, suppress;
    document.addEventListener('click', event => {
        if (event.detail && suppress?.contains(event.target)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            suppress = null;
        }
    }, true);
    document.addEventListener('pointerdown', event => {
        if (held || event.button !== 0 || !event.isPrimary) return;
        suppress = null;
        settle?.();
        const choices = 'button, label:has(input[type=radio])';
        const pressed = event.target.closest(choices);
        const group = pressed?.parentElement;
        if (!group?.hasAttribute('data-scrub') || pressed.disabled) return;
        // A palette can contain separate rows of colour and stroke width choices.
        const option = b => b.matches(choices) && b.dataset.scrubSet === pressed.dataset.scrubSet && !b.disabled && b.offsetWidth;
        const items = [...group.children].filter(option).map(measure);
        const origin = items.find(item => item.button === pressed);
        if (!origin || items.length < 2) return;
        const { pointerId, clientX, clientY } = event;
        try { event.target.setPointerCapture(pointerId); } catch { return; }
        held = true;
        const listeners = new AbortController();
        const options = { signal: listeners.signal, capture: true };
        const clampX = axis(items, 'x'), clampY = axis(items, 'y');
        const horizontal = items.every(item => item.y === origin.y);
        const vertical = items.every(item => item.x === origin.x);
        const persistent = group.querySelector(':scope > .view-glass');
        const lens = persistent || document.createElement('span');
        const animate = !reduced.matches;
        const scrollX = group.scrollLeft, scrollY = group.scrollTop;
        const holdToDrag = event.pointerType === 'touch' && (group.dataset.scrub === 'vertical' || group.scrollWidth > group.clientWidth);
        let frame, target, rise = 0, pos = { ...origin };
        const timer = setTimeout(() => move(clientX, clientY), 100);

        function highlight(next) {
            if (next === target) return;
            target?.removeAttribute('data-target');
            target = next;
            if (next) next.dataset.target = '';
        }
        function rest() {
            cancelAnimationFrame(frame);
            settle = null;
            highlight(null);
            group.classList.remove('is-dragging');
            lens.dispatchEvent(new Event('lensmove'));
            if (persistent) group.dispatchEvent(new Event('lensrest'));
            else lens.remove();
        }
        function paint() {
            const w = pos.width + rise * (vertical ? 0 : 14);
            const h = pos.height + rise * (vertical ? 6 : 12);
            Object.assign(lens.style, { left: (pos.x - w / 2) + 'px', top: (pos.y - h / 2) + 'px', width: w + 'px', height: h + 'px' });
            lens.dispatchEvent(new Event('lensmove'));
        }
        function tween(duration, draw) {
            cancelAnimationFrame(frame);
            const start = performance.now();
            function tick(now) {
                const t = Math.max(0, Math.min(1, (now - start) / duration));
                draw(1 - (1 - t) ** 3);
                if (t < 1) frame = requestAnimationFrame(tick);
            }
            frame = requestAnimationFrame(tick);
        }
        function move(cx, cy) {
            if (!target) {
                clearTimeout(timer);
                suppress = group;
                if (!persistent) {
                    lens.className = 'drag-lens';
                    lens.setAttribute('aria-hidden', 'true');
                    group.append(lens);
                }
                lens.getAnimations().forEach(animation => animation.cancel());
                group.classList.add('is-dragging');
                if (animate) tween(155, amount => { rise = amount; paint(); });
            }
            const x = clampX(origin.x + cx - clientX + group.scrollLeft - scrollX, animate);
            const y = clampY(origin.y + cy - clientY + group.scrollTop - scrollY, animate);
            const distance = item => Math.hypot(item.x - x, item.y - y);
            // Interpolate between the neighbours on either side of the
            // pointer. At an end stop keep the last button's exact size.
            let a, b;
            if (horizontal || vertical) {
                const key = horizontal ? 'x' : 'y', center = horizontal ? x : y;
                const right = items.findIndex(item => item[key] >= center);
                b = items[right] || items.at(-1);
                a = items[right - 1] || b;
            } else {
                [a, b] = [...items].sort((a, b) => distance(a) - distance(b));
            }
            const t = distance(a) / (distance(a) + distance(b) || 1);
            highlight(t < .5 ? a.button : b.button);
            pos = animate ? { x, y, width: mix(a.width, b.width, t), height: mix(a.height, b.height, t) } : (t < .5 ? a : b);
            paint();
        }
        function finish(commit) {
            held = false;
            listeners.abort();
            clearTimeout(timer);
            if (event.target.hasPointerCapture(pointerId)) event.target.releasePointerCapture(pointerId);
            if (!commit) suppress = group;
            if (!target) return;
            if (commit && target.isConnected && target.offsetWidth && !target.disabled) {
                if (pressed.contains(document.activeElement)) (target.querySelector('input') || target).focus({ preventScroll: true });
                if (!target.matches(selected) || target === pressed) target.click();
            }
            // Some controls rebuild their rows after a choice. Drop any detached
            // filter as well as the transient selection if this entire view closed.
            if (!animate || !group.offsetWidth) return rest();
            const active = [...group.children].find(b => option(b) && b.matches(selected));
            if (!active) return rest();
            if (!lens.isConnected) group.append(lens);
            highlight(active);
            const end = measure(active), start = { ...pos, rise };
            settle = rest;
            tween(210, amount => {
                if (amount === 1) return rest();
                for (const key of ['x', 'y', 'width', 'height']) pos[key] = mix(start[key], end[key], amount);
                rise = start.rise * (1 - amount);
                paint();
            });
        }
        // On a scrollable touch list a quick swipe scrolls. A hold first
        // lifts the selection so a deliberate drag can travel along the list.
        if (holdToDrag) {
            group.addEventListener('touchmove', touch => {
                if (target && touch.cancelable) touch.preventDefault();
            }, { passive: false, signal: listeners.signal });
        }
        window.addEventListener('pointermove', e => {
            if (e.pointerId !== pointerId || (holdToDrag && !target)) return;
            const distance = Math.hypot(vertical ? 0 : e.clientX - clientX, horizontal ? 0 : e.clientY - clientY);
            if (target || distance >= 4) move(e.clientX, e.clientY);
        }, options);
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            window.addEventListener(type, e => {
                if (e.pointerId === pointerId) finish(type === 'pointerup');
            }, options);
        }
        window.addEventListener('blur', () => finish(false), { signal: listeners.signal });
        window.addEventListener('keydown', e => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            finish(false);
        }, options);
    }, true);
})();
