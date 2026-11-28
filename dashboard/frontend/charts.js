// Presentation-only chart interactions with live hairline crosshair & active sample ring. Source samples remain unchanged.
const charts = new Map();
const hidden = new Map();
const SVG_NS = 'http://www.w3.org/2000/svg';
const valid = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));

export function registerChart(series, unit, meta = {}) {
    const key = [...series.map(s => s.name), unit, meta.xMode || 'time'].join('|');
    let hash = 0;
    for (const c of key) hash = ((hash << 5) - hash + c.charCodeAt(0)) | 0;
    const id = `chart-${hash >>> 0}`;
    charts.set(id, {series, unit, meta});
    return id;
}

export const seriesHidden = (id, index) => hidden.get(id)?.has(index) || false;

function clearCrosshair(svg) {
    svg?.querySelector('.chart-crosshair-layer')?.replaceChildren();
}

function drawCrosshair(svg, time, samples) {
    let layer = svg.querySelector('.chart-crosshair-layer');
    if (!layer) {
        layer = document.createElementNS(SVG_NS, 'g');
        layer.setAttribute('class', 'chart-crosshair-layer');
        layer.setAttribute('pointer-events', 'none');
        const brush = svg.querySelector('[data-brush]');
        if (brush) svg.insertBefore(layer, brush);
        else svg.append(layer);
    }
    layer.replaceChildren();
    const xmin = Number(svg.dataset.xmin), xmax = Number(svg.dataset.xmax);
    const ymin = Number(svg.dataset.ymin), ymax = Number(svg.dataset.ymax);
    const top = Number(svg.dataset.top || 16), ph = Number(svg.dataset.ph || 190);
    if (!Number.isFinite(xmin) || !Number.isFinite(xmax) || xmax <= xmin) return;
    const xOf = t => 50 + Math.max(0, Math.min(1, (t - xmin) / (xmax - xmin))) * 730;
    const yOf = v => top + (ymax - v) / (ymax - ymin) * ph;

    const cx = xOf(time);
    const guide = document.createElementNS(SVG_NS, 'line');
    guide.setAttribute('class', 'chart-crosshair');
    guide.setAttribute('x1', cx.toFixed(1));
    guide.setAttribute('x2', cx.toFixed(1));
    guide.setAttribute('y1', String(top));
    guide.setAttribute('y2', String(top + ph));
    layer.append(guide);

    if (Number.isFinite(ymin) && Number.isFinite(ymax) && ymax > ymin) {
        for (const s of samples) {
            if (s.value === null) continue;
            const px = xOf(s.uptime_ugv_s);
            const py = Math.max(top, Math.min(top + ph, yOf(s.value)));
            const ring = document.createElementNS(SVG_NS, 'circle');
            ring.setAttribute('class', 'chart-active-ring');
            ring.setAttribute('cx', px.toFixed(1));
            ring.setAttribute('cy', py.toFixed(1));
            ring.setAttribute('r', '5.5');
            ring.setAttribute('stroke', s.color || 'var(--accent)');
            layer.append(ring);

            const dot = document.createElementNS(SVG_NS, 'circle');
            dot.setAttribute('class', 'chart-active-dot');
            dot.setAttribute('cx', px.toFixed(1));
            dot.setAttribute('cy', py.toFixed(1));
            dot.setAttribute('r', '3');
            dot.setAttribute('fill', s.color || 'var(--accent)');
            layer.append(dot);
        }
    }
}

export function installChartInteractions({render, range, details}) {
    const tooltip = document.createElement('div');
    tooltip.className = 'chart-tooltip';
    tooltip.id = 'chart-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    document.body.append(tooltip);
    let selected = null;
    let activeSvg = null;
    let lastKeyInspectAt = 0;

    function hideTooltip() {
        tooltip.hidden = true;
        if (activeSvg) {
            clearCrosshair(activeSvg);
            activeSvg = null;
        }
    }

    function inspect(svg, time, clientX, clientY, fromKeyboard = false) {
        const model = charts.get(svg.dataset.chartId);
        if (!model) return;
        const isDist = model.meta?.xMode === 'distance';
        if (activeSvg && activeSvg !== svg) clearCrosshair(activeSvg);
        activeSvg = svg;
        const samples = model.series.flatMap((series, index) => {
            if (seriesHidden(svg.dataset.chartId, index)) return [];
            const pts = [...(series.points || []), ...(series.trend || [])].filter(p => valid(p[0]));
            const point = pts.reduce((best, p) => !best || Math.abs(p[0] - time) < Math.abs(best[0] - time) ? p : best, null);
            if (!point) return [];
            return [{
                series: series.name,
                color: series.color,
                uptime_ugv_s: point[0],
                value: valid(point[1]) ? point[1] : null,
                unit: model.unit,
                run: isDist ? null : (point[2] ?? null),
                boot: isDist ? null : (point[3] ?? null),
                t_s: isDist ? (point[2] ?? null) : point[0],
            }];
        });
        selected = {svg, time, samples};
        drawCrosshair(svg, time, samples);

        tooltip.replaceChildren();
        const title = document.createElement('strong');
        title.textContent = isDist
            ? `Jarak 2D ${time.toLocaleString('id-ID', {maximumFractionDigits: 1})} m`
            : `Uptime UGV ${time.toLocaleString('id-ID', {maximumFractionDigits: 2})} s`;
        tooltip.append(title);
        for (const sample of samples) {
            const row = document.createElement('div');
            row.className = 'chart-tooltip-row';
            const swatch = document.createElement('span');
            swatch.className = 'chart-tooltip-dot';
            swatch.style.background = sample.color || 'var(--muted)';
            const text = document.createElement('span');
            const xSuffix = isDist
                ? ` · d=${Number(sample.uptime_ugv_s).toLocaleString('id-ID', {maximumFractionDigits: 1})} m${sample.t_s != null ? ` (t=${Number(sample.t_s).toLocaleString('id-ID', {maximumFractionDigits: 0})} s)` : ''}`
                : ` · t=${sample.uptime_ugv_s} s`;
            text.textContent = `${sample.series}: ${sample.value === null ? 'N/A · gap' : Number(sample.value).toLocaleString('id-ID', {maximumFractionDigits: 3}) + ' ' + sample.unit}${xSuffix}`;
            row.append(swatch, text);
            tooltip.append(row);
        }
        const note = document.createElement('small');
        note.textContent = fromKeyboard
            ? 'Sampel terdekat · panah kiri/kanan geser · Enter untuk detail'
            : 'Sampel terdekat tiap seri · klik / Enter untuk run dan boot';
        tooltip.append(note);
        tooltip.hidden = false;
        tooltip.style.left = `${Math.max(8, Math.min(clientX + 16, innerWidth - tooltip.offsetWidth - 8))}px`;
        tooltip.style.top = `${Math.max(8, Math.min(clientY + 14, innerHeight - tooltip.offsetHeight - 8))}px`;
    }

    function pointerInspect(event) {
        const svg = event.target.closest('svg[data-chart-id]');
        if (!svg) { hideTooltip(); return; }
        if (event.buttons) { hideTooltip(); return; }
        const r = svg.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, ((event.clientX - r.left) / r.width * 800 - 50) / 730));
        inspect(svg, Number(svg.dataset.xmin) + ratio * (Number(svg.dataset.xmax) - Number(svg.dataset.xmin)), event.clientX, event.clientY, false);
    }

    document.addEventListener('pointermove', pointerInspect);
    document.addEventListener('pointerdown', hideTooltip);
    document.addEventListener('scroll', () => { if (performance.now() - lastKeyInspectAt > 180) hideTooltip(); }, true);

    function zoom(svg, direction) {
        if (!svg) return;
        const model = charts.get(svg.dataset.chartId);
        if (model?.meta?.xMode === 'distance') return;
        const min = Number(svg.dataset.xmin), max = Number(svg.dataset.xmax);
        const center = (min + max) / 2, half = (max - min) * (direction === 'in' ? .25 : 1);
        hideTooltip();
        range(Math.max(0, center - half), center + half, direction);
    }

    document.addEventListener('click', event => {
        const legend = event.target.closest('[data-chart-legend]');
        if (legend) {
            const id = legend.dataset.chartLegend, index = Number(legend.dataset.series);
            if (!hidden.has(id)) hidden.set(id, new Set());
            const set = hidden.get(id);
            set.has(index) ? set.delete(index) : set.add(index);
            render(); hideTooltip(); return;
        }
        const control = event.target.closest('[data-chart-zoom]');
        if (control) zoom(control.closest('.card').querySelector('svg.chart'), control.dataset.chartZoom);
    });

    document.addEventListener('pointerup', event => {
        const svg = event.target.closest('svg[data-chart-id]');
        if (!svg) return;
        // A tap inspects data; a drag is handled by the existing time brush.
        if (down && Math.abs(event.clientX - down.x) < 8 && Math.abs(event.clientY - down.y) < 8) {
            pointerInspect(event);
            if (selected?.svg === svg) {
                const cleanSamples = selected.samples.map(({color, ...rest}) => rest);
                details({basis: 'Nearest recorded sample per visible series; no interpolation', samples: cleanSamples});
            }
        }
        down = null;
    });

    let down = null;
    document.addEventListener('pointerdown', event => {
        down = event.target.closest('svg[data-chart-id]') ? {x: event.clientX, y: event.clientY} : null;
    });

    document.addEventListener('keydown', event => {
        const svg = event.target.closest('svg[data-chart-id]');
        if (event.key === 'Escape') hideTooltip();
        if (!svg) return;
        const min = Number(svg.dataset.xmin);
        if (event.key === '+' || event.key === '=' || event.key === '-') { event.preventDefault(); zoom(svg, event.key === '-' ? 'out' : 'in'); }
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const model = charts.get(svg.dataset.chartId);
            const times = [...new Set(model.series.flatMap((s, i) => seriesHidden(svg.dataset.chartId, i) ? [] : s.points.filter(p => valid(p[0])).map(p => p[0])))].sort((a, b) => a - b);
            if (!times.length) return;
            const time = selected?.svg === svg ? selected.time : min;
            const next = event.key === 'Home' ? times[0] : event.key === 'End' ? times.at(-1) : event.key === 'ArrowRight' ? (times.find(t => t > time) ?? times.at(-1)) : ([...times].reverse().find(t => t < time) ?? times[0]);
            lastKeyInspectAt = performance.now();
            const r = svg.getBoundingClientRect();
            inspect(svg, next, r.left + r.width / 2, r.top + 20, true);
        }
        if (event.key === 'Enter' && selected?.svg === svg) {
            event.preventDefault();
            const cleanSamples = selected.samples.map(({color, ...rest}) => rest);
            details({basis: 'Nearest recorded sample per visible series; no interpolation', samples: cleanSamples});
            hideTooltip();
        }
    });

    document.addEventListener('focusout', event => {
        if (event.target.matches('svg[data-chart-id]')) hideTooltip();
    });
}
