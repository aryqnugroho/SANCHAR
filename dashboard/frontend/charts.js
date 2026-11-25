// Presentation-only chart interactions. Source samples and analysis remain unchanged.
const charts = new Map();
const hidden = new Map();
const valid = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
export function registerChart(series, unit) {
    const key = [...series.map(s => s.name), unit].join('|');
    let hash = 0;
    for (const c of key) hash = ((hash << 5) - hash + c.charCodeAt(0)) | 0;
    const id = `chart-${hash >>> 0}`;
    charts.set(id, {series, unit});
    return id;
}
export const seriesHidden = (id, index) => hidden.get(id)?.has(index) || false;
export function installChartInteractions({render, range, details}) {
    const tooltip = document.createElement('div');
    tooltip.className = 'chart-tooltip';
    tooltip.id = 'chart-tooltip';
    tooltip.setAttribute('role', 'status');
    tooltip.setAttribute('aria-live', 'polite');
    tooltip.hidden = true;
    document.body.append(tooltip);
    let selected = null;
    let lastKeyInspectAt = 0;
    function inspect(svg, time, clientX, clientY) {
        const model = charts.get(svg.dataset.chartId);
        if (!model) return;
        const samples = model.series.flatMap((series, index) => {
            if (seriesHidden(svg.dataset.chartId, index)) return [];
            const points = series.points.filter(p => valid(p[0]));
            const point = points.reduce((best, p) => !best || Math.abs(p[0] - time) < Math.abs(best[0] - time) ? p : best, null);
            return point ? [{series:series.name, uptime_ugv_s:point[0], value:valid(point[1])?point[1]:null, unit:model.unit, run:point[2]??null, boot:point[3]??null}] : [];
        });
        selected = {svg, time, samples};
        tooltip.replaceChildren();
        const title = document.createElement('strong');
        title.textContent = `Uptime UGV ${time.toLocaleString('id-ID', {maximumFractionDigits:2})} s`;
        tooltip.append(title);
        for (const sample of samples) {
            const row = document.createElement('div');
            row.textContent = `${sample.series}: ${sample.value === null ? 'N/A · gap' : sample.value.toLocaleString('id-ID', {maximumFractionDigits:3})+' '+sample.unit} · t=${sample.uptime_ugv_s} s`;
            tooltip.append(row);
        }
        const note = document.createElement('small');
        note.textContent = 'Sampel terdekat tiap seri · klik / Enter untuk run dan boot';
        tooltip.append(note);
        tooltip.hidden = false;
        tooltip.style.left = `${Math.max(8, Math.min(clientX+14, innerWidth-tooltip.offsetWidth-8))}px`;
        tooltip.style.top = `${Math.max(8, Math.min(clientY+14, innerHeight-tooltip.offsetHeight-8))}px`;
    }
    function pointerInspect(event) {
        const svg = event.target.closest('svg[data-chart-id]');
        if (!svg) { tooltip.hidden = true; return; }
        if (event.buttons) { tooltip.hidden = true; return; }
        const r = svg.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, ((event.clientX-r.left)/r.width*800-50)/730));
        inspect(svg, Number(svg.dataset.xmin) + ratio*(Number(svg.dataset.xmax)-Number(svg.dataset.xmin)), event.clientX, event.clientY);
    }
    document.addEventListener('pointermove', pointerInspect);
    document.addEventListener('pointerdown', () => {tooltip.hidden=true;});
    document.addEventListener('scroll', () => {if (performance.now() - lastKeyInspectAt > 180) tooltip.hidden=true;}, true);
    function zoom(svg, direction) {
        if (!svg) return;
        const min=Number(svg.dataset.xmin), max=Number(svg.dataset.xmax);
        const center=(min+max)/2, half=(max-min)*(direction==='in'?.25:1);
        tooltip.hidden=true;
        range(Math.max(0,center-half),center+half,direction);
    }
    document.addEventListener('click', event => {
        const legend=event.target.closest('[data-chart-legend]');
        if (legend) {
            const id=legend.dataset.chartLegend, index=Number(legend.dataset.series);
            if (!hidden.has(id)) hidden.set(id,new Set());
            const set=hidden.get(id);
            set.has(index)?set.delete(index):set.add(index);
            render(); tooltip.hidden=true; return;
        }
        const control=event.target.closest('[data-chart-zoom]');
        if (control) zoom(control.closest('.card').querySelector('svg.chart'), control.dataset.chartZoom);
    });
    document.addEventListener('pointerup', event => {
        const svg=event.target.closest('svg[data-chart-id]');
        if (!svg) return;
        // A tap inspects data; a drag is handled by the existing time brush.
        if (down && Math.abs(event.clientX-down.x)<8 && Math.abs(event.clientY-down.y)<8) {
            pointerInspect(event);
            if (selected?.svg===svg) details({basis:'Nearest recorded sample per visible series; no interpolation',samples:selected.samples});
        }
        down=null;
    });
    let down=null;
    document.addEventListener('pointerdown', event=>{down=event.target.closest('svg[data-chart-id]')?{x:event.clientX,y:event.clientY}:null;});
    document.addEventListener('keydown', event => {
        const svg=event.target.closest('svg[data-chart-id]');
        if (event.key==='Escape') tooltip.hidden=true;
        if (!svg) return;
        const min=Number(svg.dataset.xmin), max=Number(svg.dataset.xmax);
        if (event.key==='+' || event.key==='=' || event.key==='-') {event.preventDefault();zoom(svg,event.key==='-'?'out':'in');}
        if (['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) {
            event.preventDefault();
            const model=charts.get(svg.dataset.chartId);
            const times=[...new Set(model.series.flatMap((s,i)=>seriesHidden(svg.dataset.chartId,i)?[]:s.points.filter(p=>valid(p[0])).map(p=>p[0])))].sort((a,b)=>a-b);
            if (!times.length) return;
            const time=selected?.svg===svg?selected.time:min;
            const next=event.key==='Home'?times[0]:event.key==='End'?times.at(-1):event.key==='ArrowRight'?(times.find(t=>t>time)??times.at(-1)):([...times].reverse().find(t=>t<time)??times[0]);
            lastKeyInspectAt = performance.now();
            const r=svg.getBoundingClientRect();inspect(svg,next,r.left+r.width/2,r.top+20);
        }
        if (event.key==='Enter' && selected?.svg===svg) {event.preventDefault();details({basis:'Nearest recorded sample per visible series; no interpolation',samples:selected.samples});tooltip.hidden=true;}
    });
    document.addEventListener('focusout', event=>{if(event.target.matches('svg[data-chart-id]'))tooltip.hidden=true;});
}
