// ============================================================
// Toko TN Dashboard + TN / Crossdock Report Export  (v1.2.0)
// Separate from the main delivery dashboard.
// Data source: InterTransferService (inter-branch TN transfers)
// ============================================================

const TN_STATUS_META = {
    created:    { label: 'Created',    cls: 'bg-gray-100 text-gray-800' },
    loaded:     { label: 'Loaded',     cls: 'bg-blue-100 text-blue-800' },
    in_transit: { label: 'In Transit', cls: 'bg-blue-500 text-white' },
    crossdock:  { label: 'Crossdock',  cls: 'bg-orange-500 text-white' },
    completed:  { label: 'Completed',  cls: 'bg-green-500 text-white' }
};

function tnDefaultRange() {
    const today = new Date();
    const from = new Date(today);
    from.setDate(from.getDate() - 7);
    const to = new Date(today);
    to.setDate(to.getDate() + 7);
    return { from: from.toISOString().split('T')[0], to: to.toISOString().split('T')[0] };
}

function tnFilters() {
    if (!state.tnDash) {
        const r = tnDefaultRange();
        state.tnDash = { from: r.from, to: r.to, outlet: '', status: '' };
    }
    return state.tnDash;
}

function tnIsOutletUser() {
    const role = state.user?.role || 'outlet';
    return !['admin', 'warehouse', 'warehouse_supervisor', 'warehouse_staff', 'driver'].includes(role);
}

// Transfers visible to this user + filters applied
function tnGetFilteredTransfers() {
    const f = tnFilters();
    let list = InterTransferService.getTransfers();

    // Outlet users: only their own outlet (sender or receiver)
    const myOutlet = state.user?.outlet_code;
    if (tnIsOutletUser() && myOutlet) {
        list = list.filter(t => t.sender_outlet === myOutlet || t.receiver_outlet === myOutlet);
    }
    if (f.outlet) {
        list = list.filter(t => t.sender_outlet === f.outlet || t.receiver_outlet === f.outlet);
    }
    if (f.status) {
        list = list.filter(t => t.status === f.status);
    }
    const fromTs = f.from ? new Date(f.from + 'T00:00:00').getTime() : -Infinity;
    const toTs = f.to ? new Date(f.to + 'T23:59:59').getTime() : Infinity;
    list = list.filter(t => {
        const ts = new Date(t.created_at).getTime();
        return ts >= fromTs && ts <= toTs;
    });
    return list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

function tnOutletName(code) {
    const o = InterTransferService.getOutlets().find(x => x.outlet_code === code);
    return o ? o.outlet_name : '';
}

function tnHoursSince(iso) {
    if (!iso) return null;
    return (Date.now() - new Date(iso).getTime()) / 3600000;
}

function tnFmt(iso) {
    return iso ? new Date(iso).toLocaleString() : '-';
}

function tnLogEntry(t, actions) {
    return (t.tracking_log || []).filter(l => actions.includes(l.action)).pop() || null;
}

function tnLeadTimeHours(t) {
    if (t.status !== 'completed' || !t.unloaded_at) return null;
    return (new Date(t.unloaded_at) - new Date(t.created_at)) / 3600000;
}

// ---------- Page ----------
function renderTnDashboard() {
    const f = tnFilters();
    const outlets = InterTransferService.getOutlets();
    const outletUser = tnIsOutletUser();

    return `
        <div class="h-full overflow-y-auto">
            <div class="container mx-auto px-3 py-4 pb-32">
                <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <h2 class="text-xl md:text-3xl font-bold text-gray-800">
                        <i class="fas fa-store text-purple-600 mr-2"></i>Toko TN Dashboard
                    </h2>
                    <div class="flex gap-2">
                        <button onclick="exportTnReport()" class="bg-green-600 hover:bg-green-700 text-white px-3 py-2 rounded-lg text-sm font-semibold">
                            <i class="fas fa-file-excel mr-1"></i>Export TN Report
                        </button>
                        <button onclick="navigateTo('inter-transfer-list')" class="bg-blue-500 hover:bg-blue-600 text-white px-3 py-2 rounded-lg text-sm font-semibold">
                            <i class="fas fa-list mr-1"></i>Transfers
                        </button>
                    </div>
                </div>

                <!-- Filters -->
                <div class="bg-white rounded-lg shadow p-3 mb-4">
                    <div class="grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
                        <div>
                            <label class="block text-xs text-gray-600 mb-1">From (created)</label>
                            <input type="date" id="tnFrom" value="${f.from}" class="w-full px-2 py-2 border rounded text-sm">
                        </div>
                        <div>
                            <label class="block text-xs text-gray-600 mb-1">To</label>
                            <input type="date" id="tnTo" value="${f.to}" class="w-full px-2 py-2 border rounded text-sm">
                        </div>
                        ${outletUser ? '' : `
                        <div>
                            <label class="block text-xs text-gray-600 mb-1">Outlet</label>
                            <select id="tnOutlet" class="w-full px-2 py-2 border rounded text-sm">
                                <option value="">All outlets</option>
                                ${outlets.map(o => `<option value="${o.outlet_code}" ${f.outlet === o.outlet_code ? 'selected' : ''}>${o.outlet_code} - ${o.outlet_name}</option>`).join('')}
                            </select>
                        </div>`}
                        <div>
                            <label class="block text-xs text-gray-600 mb-1">Status</label>
                            <select id="tnStatus" class="w-full px-2 py-2 border rounded text-sm">
                                <option value="">All status</option>
                                ${Object.entries(TN_STATUS_META).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v.label}</option>`).join('')}
                            </select>
                        </div>
                        <div class="flex gap-2">
                            <button onclick="applyTnFilters()" class="flex-1 bg-purple-600 hover:bg-purple-700 text-white px-3 py-2 rounded text-sm font-semibold">
                                <i class="fas fa-filter mr-1"></i>Apply
                            </button>
                            <button onclick="resetTnFilters()" class="bg-gray-200 hover:bg-gray-300 px-3 py-2 rounded text-sm" title="Reset to H-7..H+7">
                                <i class="fas fa-undo"></i>
                            </button>
                        </div>
                    </div>
                    ${outletUser ? `<p class="text-xs text-gray-500 mt-2"><i class="fas fa-lock mr-1"></i>Showing transfers for your outlet only (${state.user?.outlet_code || ''})</p>` : ''}
                </div>

                <div id="tnDashBody"><p class="text-center text-gray-500 py-8">Loading...</p></div>
            </div>
        </div>
    `;
}

function applyTnFilters() {
    const f = tnFilters();
    f.from = document.getElementById('tnFrom')?.value || '';
    f.to = document.getElementById('tnTo')?.value || '';
    f.outlet = document.getElementById('tnOutlet')?.value || '';
    f.status = document.getElementById('tnStatus')?.value || '';
    loadTnDashboard();
}

function resetTnFilters() {
    state.tnDash = null;
    render();
}

function loadTnDashboard() {
    const body = document.getElementById('tnDashBody');
    if (!body) return;
    const list = tnGetFilteredTransfers();

    const count = s => list.filter(t => t.status === s).length;
    const completed = list.filter(t => t.status === 'completed');
    const leadTimes = completed.map(tnLeadTimeHours).filter(v => v !== null);
    const avgLead = leadTimes.length ? (leadTimes.reduce((a, b) => a + b, 0) / leadTimes.length) : null;
    const viaCrossdock = list.filter(t => (t.tracking_log || []).some(l => l.action === 'unloaded_crossdock')).length;
    const withPod = completed.filter(t => t.pod_path).length;

    const crossdockNow = list.filter(t => t.status === 'crossdock')
        .map(t => ({ t, hrs: tnHoursSince(t.unloaded_at || t.created_at) }))
        .sort((a, b) => b.hrs - a.hrs);

    // Route summary
    const routes = {};
    list.forEach(t => {
        const k = `${t.sender_outlet}→${t.receiver_outlet}`;
        if (!routes[k]) routes[k] = { from: t.sender_outlet, to: t.receiver_outlet, total: 0, completed: 0, open: 0 };
        routes[k].total++;
        if (t.status === 'completed') routes[k].completed++; else routes[k].open++;
    });
    const routeRows = Object.values(routes).sort((a, b) => b.total - a.total).slice(0, 15);

    // Package (satuan/size) mix
    const pkg = {};
    list.forEach(t => {
        const k = `${t.items?.[0]?.unit || t.unit || 'Koli'} ${t.items?.[0]?.size || t.size || 'M'}`;
        pkg[k] = (pkg[k] || 0) + 1;
    });

    const card = (label, val, color, icon) => `
        <div class="bg-white rounded-lg shadow p-3">
            <div class="flex items-center justify-between mb-1">
                <p class="text-gray-500 text-xs">${label}</p>
                <i class="fas ${icon} text-xl text-${color}-200"></i>
            </div>
            <p class="text-2xl font-bold text-${color}-600">${val}</p>
        </div>`;

    const agingCls = h => h >= 48 ? 'bg-red-100 text-red-800' : h >= 24 ? 'bg-yellow-100 text-yellow-800' : 'bg-green-100 text-green-800';

    body.innerHTML = `
        <!-- KPI cards -->
        <div class="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 mb-4">
            ${card('Total TN', list.length, 'purple', 'fa-tags')}
            ${card('Created', count('created'), 'gray', 'fa-plus-circle')}
            ${card('In Transit', count('in_transit') + count('loaded'), 'blue', 'fa-truck')}
            ${card('At Crossdock', count('crossdock'), 'orange', 'fa-warehouse')}
            ${card('Completed', completed.length, 'green', 'fa-check-circle')}
            ${card('Via Crossdock', viaCrossdock, 'yellow', 'fa-random')}
            ${card('Avg Lead Time', avgLead === null ? '-' : `${avgLead.toFixed(1)}h`, 'indigo', 'fa-stopwatch')}
            ${card('POD Captured', `${withPod}/${completed.length}`, 'teal', 'fa-camera')}
        </div>

        <!-- Crossdock aging -->
        <div class="bg-white rounded-lg shadow p-4 mb-4">
            <h3 class="text-lg font-bold mb-1"><i class="fas fa-warehouse text-orange-500 mr-2"></i>Crossdock Queue (waiting at warehouse)</h3>
            <p class="text-xs text-gray-500 mb-3">Aging: <span class="px-1 bg-green-100 rounded">&lt;24h</span> <span class="px-1 bg-yellow-100 rounded">24-48h</span> <span class="px-1 bg-red-100 rounded">&gt;48h</span></p>
            ${crossdockNow.length === 0 ? '<p class="text-gray-500 text-sm text-center py-3">No transfers waiting at crossdock</p>' : `
            <div class="overflow-x-auto">
                <table class="w-full text-sm">
                    <thead class="bg-gray-100"><tr>
                        <th class="px-2 py-2 text-left">TN</th><th class="px-2 py-2 text-left">From → To</th>
                        <th class="px-2 py-2 text-left">Received at WH</th><th class="px-2 py-2 text-left">Received by</th>
                        <th class="px-2 py-2 text-center">Waiting</th>
                    </tr></thead>
                    <tbody>
                        ${crossdockNow.map(({ t, hrs }) => `
                        <tr class="border-b hover:bg-gray-50 cursor-pointer" onclick="viewTransferDetails('${t.id}')">
                            <td class="px-2 py-2 font-mono text-xs font-semibold">${t.transfer_number}</td>
                            <td class="px-2 py-2 text-xs">${t.sender_outlet} → ${t.receiver_outlet}<div class="text-gray-500">${tnOutletName(t.receiver_outlet)}</div></td>
                            <td class="px-2 py-2 text-xs">${tnFmt(t.unloaded_at)}</td>
                            <td class="px-2 py-2 text-xs">${t.receiver_name || '-'}</td>
                            <td class="px-2 py-2 text-center"><span class="px-2 py-1 rounded text-xs font-semibold ${agingCls(hrs)}">${hrs.toFixed(1)}h</span></td>
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>`}
        </div>

        <div class="grid md:grid-cols-2 gap-4 mb-4">
            <!-- Route summary -->
            <div class="bg-white rounded-lg shadow p-4">
                <h3 class="text-lg font-bold mb-3"><i class="fas fa-route text-blue-500 mr-2"></i>Top Routes</h3>
                ${routeRows.length === 0 ? '<p class="text-gray-500 text-sm text-center py-3">No data</p>' : `
                <table class="w-full text-sm">
                    <thead class="bg-gray-100"><tr><th class="px-2 py-1 text-left">From → To</th><th class="px-2 py-1 text-center">Total</th><th class="px-2 py-1 text-center">Open</th><th class="px-2 py-1 text-center">Done</th></tr></thead>
                    <tbody>${routeRows.map(r => `
                        <tr class="border-b"><td class="px-2 py-1 text-xs font-mono">${r.from} → ${r.to}</td>
                        <td class="px-2 py-1 text-center font-semibold">${r.total}</td>
                        <td class="px-2 py-1 text-center text-orange-600">${r.open}</td>
                        <td class="px-2 py-1 text-center text-green-600">${r.completed}</td></tr>`).join('')}
                    </tbody>
                </table>`}
            </div>
            <!-- Package mix -->
            <div class="bg-white rounded-lg shadow p-4">
                <h3 class="text-lg font-bold mb-3"><i class="fas fa-boxes text-purple-500 mr-2"></i>Package Mix (Satuan / Size)</h3>
                ${Object.keys(pkg).length === 0 ? '<p class="text-gray-500 text-sm text-center py-3">No data</p>' :
                Object.entries(pkg).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
                    const pct = list.length ? Math.round(v / list.length * 100) : 0;
                    return `<div class="mb-2"><div class="flex justify-between text-sm"><span>${k}</span><span class="font-semibold">${v} (${pct}%)</span></div>
                        <div class="w-full bg-gray-200 rounded h-2"><div class="bg-purple-500 h-2 rounded" style="width:${pct}%"></div></div></div>`;
                }).join('')}
            </div>
        </div>

        <!-- All transfers in range -->
        <div class="bg-white rounded-lg shadow p-4">
            <h3 class="text-lg font-bold mb-3"><i class="fas fa-table text-gray-600 mr-2"></i>Transfers in Range (${list.length})</h3>
            ${list.length === 0 ? '<p class="text-gray-500 text-sm text-center py-3">No transfers for selected filters</p>' : `
            <div class="overflow-x-auto">
                <table class="w-full text-sm">
                    <thead class="bg-gray-100"><tr>
                        <th class="px-2 py-2 text-left">TN</th><th class="px-2 py-2 text-left">From → To</th>
                        <th class="px-2 py-2 text-left">Package</th><th class="px-2 py-2 text-center">Status</th>
                        <th class="px-2 py-2 text-left">Created</th><th class="px-2 py-2 text-left">Delivered</th>
                        <th class="px-2 py-2 text-center">POD</th>
                    </tr></thead>
                    <tbody>
                        ${list.slice(0, 200).map(t => {
                            const m = TN_STATUS_META[t.status] || { label: t.status, cls: 'bg-gray-100' };
                            return `
                            <tr class="border-b hover:bg-gray-50">
                                <td class="px-2 py-2 font-mono text-xs font-semibold">${t.transfer_number}</td>
                                <td class="px-2 py-2 text-xs">${t.sender_outlet} → ${t.receiver_outlet}</td>
                                <td class="px-2 py-2 text-xs">${t.items?.[0]?.unit || t.unit || 'Koli'} · ${t.items?.[0]?.size || t.size || 'M'}</td>
                                <td class="px-2 py-2 text-center"><span class="px-2 py-1 rounded text-xs font-semibold ${m.cls}">${m.label}</span></td>
                                <td class="px-2 py-2 text-xs">${tnFmt(t.created_at)}</td>
                                <td class="px-2 py-2 text-xs">${t.status === 'completed' ? tnFmt(t.unloaded_at) : '-'}</td>
                                <td class="px-2 py-2 text-center">${t.pod_path ? `<button onclick="viewPodPhoto('${t.pod_path}')" class="text-blue-600 text-xs"><i class="fas fa-camera"></i></button>` : '-'}</td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
                ${list.length > 200 ? `<p class="text-xs text-gray-500 mt-2">Showing latest 200 of ${list.length}. Use Export for full list.</p>` : ''}
            </div>`}
        </div>
    `;
}

// ---------- Excel Export ----------
async function exportTnReport() {
    try {
        if (typeof XLSX === 'undefined') {
            showToast('Excel library not loaded', 'error');
            return;
        }
        const list = tnGetFilteredTransfers();
        if (list.length === 0) {
            showToast('No TN transfers for selected filters', 'error');
            return;
        }

        // Signed POD URLs (best effort)
        let pods = {};
        try {
            const res = await axios.get('/api/pod/map');
            pods = res.data.pods || {};
        } catch (e) {
            console.warn('POD map unavailable for export', e);
        }
        const podUrl = t => (pods[t.transfer_number]?.url) || (t.pod_path ? t.pod_path : '-');

        const wb = XLSX.utils.book_new();

        // Sheet 1: TN Transfers (one row per TN, full history)
        const rows = list.map(t => {
            const loadLog = tnLogEntry(t, ['loaded']);
            const cdLog = tnLogEntry(t, ['unloaded_crossdock']);
            const reloadLog = tnLogEntry(t, ['reloaded_from_crossdock']);
            const destLog = tnLogEntry(t, ['unloaded_destination']);
            const lead = tnLeadTimeHours(t);
            return {
                'TN Number': t.transfer_number,
                'Status': (TN_STATUS_META[t.status]?.label) || t.status,
                'From Code': t.sender_outlet,
                'From Outlet': tnOutletName(t.sender_outlet),
                'To Code': t.receiver_outlet,
                'To Outlet': tnOutletName(t.receiver_outlet),
                'Satuan': t.items?.[0]?.unit || t.unit || 'Koli',
                'Size': t.items?.[0]?.size || t.size || 'M',
                'Shipment Package': t.package_summary || '-',
                'Notes': t.notes || '',
                'Created At': tnFmt(t.created_at),
                'Created By': t.created_by || '-',
                'Created At Outlet': t.created_by_outlet || '-',
                'Loaded At': tnFmt(t.loaded_at || loadLog?.timestamp),
                'Loaded By': t.loaded_by || loadLog?.user || '-',
                'Driver (Loading)': t.driver_name || loadLog?.driver || '-',
                'Via Crossdock': cdLog ? 'Yes' : 'No',
                'Crossdock Received At': cdLog ? tnFmt(cdLog.timestamp) : '-',
                'Crossdock Received By': cdLog?.receiver || '-',
                'Crossdock Unloaded By': cdLog?.user || '-',
                'Reloaded At': tnFmt(t.reloaded_at || reloadLog?.timestamp),
                'Reloaded By': t.reloaded_by || reloadLog?.user || '-',
                'Driver (Reload)': t.reload_driver || reloadLog?.driver || '-',
                'Delivered At': destLog ? tnFmt(destLog.timestamp) : (t.status === 'completed' ? tnFmt(t.unloaded_at) : '-'),
                'Delivered By': destLog?.user || (t.status === 'completed' ? t.unloaded_by : '') || '-',
                'Outlet Receiver (Signature)': destLog?.receiver || (t.status === 'completed' ? t.receiver_name : '') || '-',
                'Lead Time (hours)': lead === null ? '-' : Number(lead.toFixed(2)),
                'POD Photo': t.pod_path ? podUrl(t) : '-',
                'POD Taken By': t.pod_uploaded_by || '-',
                'POD Taken At': tnFmt(t.pod_uploaded_at)
            };
        });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'TN Transfers');

        // Sheet 2: Crossdock
        const cdRows = list.filter(t => (t.tracking_log || []).some(l => l.action === 'unloaded_crossdock')).map(t => {
            const cdLog = tnLogEntry(t, ['unloaded_crossdock']);
            const reloadLog = tnLogEntry(t, ['reloaded_from_crossdock']);
            const inAt = cdLog?.timestamp;
            const outAt = t.reloaded_at || reloadLog?.timestamp;
            const dwell = inAt ? ((outAt ? new Date(outAt) : new Date()) - new Date(inAt)) / 3600000 : null;
            return {
                'TN Number': t.transfer_number,
                'From': `${t.sender_outlet} ${tnOutletName(t.sender_outlet)}`,
                'Final Destination': `${t.receiver_outlet} ${tnOutletName(t.receiver_outlet)}`,
                'Arrived at Warehouse': tnFmt(inAt),
                'Received by (WH)': cdLog?.receiver || '-',
                'Unloaded by': cdLog?.user || '-',
                'Reloaded At': tnFmt(outAt),
                'Reloaded By': t.reloaded_by || reloadLog?.user || '-',
                'Reload Driver': t.reload_driver || reloadLog?.driver || '-',
                'Dwell Time (hours)': dwell === null ? '-' : Number(dwell.toFixed(2)),
                'Still at Crossdock': t.status === 'crossdock' ? 'YES' : 'No',
                'Current Status': (TN_STATUS_META[t.status]?.label) || t.status
            };
        });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cdRows.length ? cdRows : [{ 'Info': 'No crossdock transfers in selected range' }]), 'Crossdock');

        // Sheet 3: Full audit trail (every event)
        const audit = [];
        list.forEach(t => (t.tracking_log || []).forEach(l => audit.push({
            'TN Number': t.transfer_number,
            'Time': tnFmt(l.timestamp),
            'Action': l.action,
            'User': l.user || '-',
            'Outlet': l.outlet || '-',
            'Driver': l.driver || '-',
            'Receiver': l.receiver || '-',
            'Details': l.details || ''
        })));
        audit.sort((a, b) => (a['TN Number'] + a.Time).localeCompare(b['TN Number'] + b.Time));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(audit.length ? audit : [{ 'Info': 'No events' }]), 'Audit Trail');

        // Sheet 4: Summary
        const f = tnFilters();
        const summary = [
            { 'Metric': 'Report generated', 'Value': new Date().toLocaleString() },
            { 'Metric': 'Generated by', 'Value': state.user?.full_name || state.user?.username || '-' },
            { 'Metric': 'Date range (created)', 'Value': `${f.from || '-'} to ${f.to || '-'}` },
            { 'Metric': 'Outlet filter', 'Value': f.outlet || (tnIsOutletUser() ? state.user?.outlet_code : 'All') },
            { 'Metric': 'Status filter', 'Value': f.status || 'All' },
            { 'Metric': 'Total TN', 'Value': list.length },
            ...Object.keys(TN_STATUS_META).map(s => ({ 'Metric': `Status: ${TN_STATUS_META[s].label}`, 'Value': list.filter(t => t.status === s).length })),
            { 'Metric': 'Went via crossdock', 'Value': cdRows.length },
            { 'Metric': 'Completed with POD', 'Value': list.filter(t => t.status === 'completed' && t.pod_path).length }
        ];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), 'Summary');

        XLSX.writeFile(wb, `APD_OASIS_TN_Report_${f.from || 'all'}_to_${f.to || 'all'}.xlsx`);
        showToast(`TN report exported (${list.length} transfers)`, 'success');
    } catch (error) {
        console.error('TN export error:', error);
        showToast('Failed to export TN report', 'error');
    }
}

// Scripts load after app.js's first render(): re-render if we landed directly on this page
if (typeof state !== 'undefined' && state.currentPage === 'tn-dashboard' && typeof render === 'function') {
    render();
}
