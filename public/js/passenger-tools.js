/**
 * passenger-tools.js
 * Implements Scheduled Timetable Engine, Offline Mode / Fare Table Viewer,
 * and In-App QR Code Scanner & Printable Stop/Bus QR Generator for Nellai72.
 */
(function () {
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  window.escapeHtml = escapeHtml;

  const DEFAULT_SCHEDULE = {
    firstBus: '05:30',
    lastBus: '22:00',
    frequencyMins: 20,
    operatingDays: 'Daily'
  };

  class ScheduleHelper {
    static parseTimeMinutes(hhmm) {
      if (typeof hhmm === 'number' && !isNaN(hhmm)) return hhmm;
      const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return null;
      const h = parseInt(m[1], 10);
      const min = parseInt(m[2], 10);
      if (h < 0 || h > 29 || min < 0 || min > 59) return null;
      return h * 60 + min;
    }

    static formatTime12h(minutesOrHHMM, isTa = false) {
      let totalMins = typeof minutesOrHHMM === 'number'
        ? minutesOrHHMM
        : this.parseTimeMinutes(minutesOrHHMM);
      if (totalMins === null || isNaN(totalMins)) return String(minutesOrHHMM || '--:--');
      totalMins = ((Math.round(totalMins) % 1440) + 1440) % 1440;
      const h24 = Math.floor(totalMins / 60);
      const mins = totalMins % 60;
      const period = h24 >= 12 ? 'PM' : 'AM';
      let h12 = h24 % 12;
      if (h12 === 0) h12 = 12;
      const hh = String(h12).padStart(2, '0');
      const mm = String(mins).padStart(2, '0');
      if (isTa) {
        let taPeriod = 'காலை';
        if (h24 < 5) taPeriod = 'அதிகாலை';
        else if (h24 >= 12 && h24 < 16) taPeriod = 'மதியம்';
        else if (h24 >= 16 && h24 < 19) taPeriod = 'மாலை';
        else if (h24 >= 19) taPeriod = 'இரவு';
        return `${taPeriod} ${hh}:${mm}`;
      }
      return `${hh}:${mm} ${period}`;
    }

    static getSchedule(route) {
      let storedMap = {};
      try {
        storedMap = JSON.parse(localStorage.getItem('nellai_route_schedules') || '{}');
      } catch (_) {}

      const firstStop = route && Array.isArray(route.stops) && route.stops[0] ? route.stops[0] : null;
      const raw = (route && route.schedule) ||
        (firstStop && firstStop._routeSchedule) ||
        (route && route.id && storedMap[route.id]) ||
        null;

      const isEstimated = !raw || (!raw.firstBus && !raw.lastBus);
      const firstBus = (raw && raw.firstBus) || DEFAULT_SCHEDULE.firstBus;
      const lastBus = (raw && raw.lastBus) || DEFAULT_SCHEDULE.lastBus;
      const freqNum = raw && raw.frequencyMins ? parseInt(raw.frequencyMins, 10) : DEFAULT_SCHEDULE.frequencyMins;
      const frequencyMins = (!isNaN(freqNum) && freqNum >= 5 && freqNum <= 240) ? freqNum : DEFAULT_SCHEDULE.frequencyMins;
      const operatingDays = (raw && raw.operatingDays) || DEFAULT_SCHEDULE.operatingDays;

      return {
        firstBus,
        lastBus,
        frequencyMins,
        operatingDays,
        isEstimated
      };
    }

    static buildDeparturesList(schedule, stopIdx = 0) {
      const startMins = this.parseTimeMinutes(schedule.firstBus) ?? 330;
      let endMins = this.parseTimeMinutes(schedule.lastBus) ?? 1320;
      if (endMins < startMins) endMins += 1440;
      const freq = Math.max(5, Number(schedule.frequencyMins) || 20);
      const stopOffsetMins = Math.max(0, Number(stopIdx) || 0) * 2;

      const slots = [];
      for (let m = startMins; m <= endMins && slots.length < 300; m += freq) {
        slots.push(m + stopOffsetMins);
      }
      if (slots.length === 0) slots.push(startMins + stopOffsetMins);
      return slots;
    }

    static getNextDepartureInfo(route, stopIdx = 0, isTa = false, now = new Date()) {
      const sched = this.getSchedule(route);
      const stopOffsetMins = Math.max(0, Number(stopIdx) || 0) * 2;
      const baseSlots = this.buildDeparturesList(sched, stopIdx);
      const nowMins = now.getHours() * 60 + now.getMinutes();

      const firstStopMins = baseSlots[0];
      const lastStopMins = baseSlots[baseSlots.length - 1];

      let status = 'upcoming';
      let nextMins = baseSlots.find((m) => m >= nowMins);
      let minsUntilNext = 0;

      if (nowMins < firstStopMins) {
        status = 'before_first';
        nextMins = firstStopMins;
        minsUntilNext = firstStopMins - nowMins;
      } else if (nextMins === undefined) {
        status = 'ended';
        nextMins = firstStopMins;
        minsUntilNext = (1440 - nowMins) + firstStopMins;
      } else {
        minsUntilNext = nextMins - nowMins;
      }

      const firstBusStr = this.formatTime12h(firstStopMins, isTa);
      const lastBusStr = this.formatTime12h(lastStopMins, isTa);
      const nextTimeStr = this.formatTime12h(nextMins, isTa);

      const departures = baseSlots.map((m) => ({
        mins: m,
        label: this.formatTime12h(m, isTa),
        isPast: status !== 'before_first' && m < nowMins,
        isNext: status !== 'ended' && m === nextMins
      }));

      let statusText = '';
      if (status === 'before_first') {
        statusText = isTa
          ? `முதல் பேருந்து ${nextTimeStr} (${minsUntilNext} நிமிடத்தில்)`
          : `First bus at ${nextTimeStr} (in ${this.formatDuration(minsUntilNext, isTa)})`;
      } else if (status === 'ended') {
        statusText = isTa
          ? `இன்றைய சேவை முடிந்தது • நாளை ${firstBusStr}`
          : `Service ended today • Next tomorrow ${firstBusStr}`;
      } else if (minsUntilNext <= 1) {
        statusText = isTa
          ? `இப்போது புறப்படும் நேரம் (${nextTimeStr})`
          : `Due now (${nextTimeStr})`;
      } else {
        statusText = isTa
          ? `அடுத்த பேருந்து: ${nextTimeStr} (${this.formatDuration(minsUntilNext, isTa)})`
          : `Next scheduled: ${nextTimeStr} (in ${this.formatDuration(minsUntilNext, isTa)})`;
      }

      return {
        schedule: sched,
        stopOffsetMins,
        firstBusStr,
        lastBusStr,
        nextTimeStr,
        minsUntilNext,
        status,
        statusText,
        departures
      };
    }

    static formatDuration(mins, isTa = false) {
      const m = Math.max(0, Math.round(mins));
      if (m < 60) return isTa ? `${m} நிமி.` : `${m} min`;
      const h = Math.floor(m / 60);
      const rem = m % 60;
      if (rem === 0) return isTa ? `${h} மணி` : `${h} hr`;
      return isTa ? `${h} மணி ${rem} நிமி.` : `${h}h ${rem}m`;
    }

    static renderInlineCard(route, stopIdx = 0, isTa = false) {
      if (!route) return '';
      const info = this.getNextDepartureInfo(route, stopIdx, isTa);
      const freqWord = isTa ? `${info.schedule.frequencyMins} நிமி. இடைவெளி` : `Every ${info.schedule.frequencyMins} min`;
      const firstLbl = isTa ? 'முதல் பேருந்து' : 'First Bus';
      const lastLbl = isTa ? 'கடைசி பேருந்து' : 'Last Bus';
      const freqLbl = isTa ? 'இடைவெளி' : 'Frequency';
      const viewBtnLbl = isTa ? 'முழு அட்டவணை' : 'Full Schedule';
      const statusPillBg = info.status === 'ended' ? '#fef2f2' : '#eff6ff';
      const statusPillColor = info.status === 'ended' ? '#b91c1c' : '#1d4ed8';

      return `
        <div class="schedule-inline-box">
          <div class="schedule-inline-top">
            <span class="schedule-next-pill" style="background:${statusPillBg}; color:${statusPillColor};">
              🕐 ${escapeHtml(info.statusText)}
            </span>
            <button type="button" class="btn btn-xs btn-outline schedule-view-btn" onclick="event.stopPropagation(); passengerTools.openTimetableModal('${escapeHtml(route.id)}', ${Number(stopIdx) || 0})">
              <i data-lucide="calendar-clock" style="width:12px;height:12px;"></i> ${escapeHtml(viewBtnLbl)}
            </button>
          </div>
          <div class="schedule-inline-metrics">
            <span><strong>${firstLbl}:</strong> ${escapeHtml(info.firstBusStr)}</span>
            <span>•</span>
            <span><strong>${lastLbl}:</strong> ${escapeHtml(info.lastBusStr)}</span>
            <span>•</span>
            <span><strong>${freqLbl}:</strong> ${escapeHtml(freqWord)}</span>
          </div>
        </div>
      `;
    }
  }
  window.ScheduleHelper = ScheduleHelper;

  class PassengerToolsController {
    constructor() {
      this._qrStream = null;
      this._qrScanRaf = null;
      this._qrScanActive = false;
      this._facingMode = 'environment';
      this._barcodeDetector = null;
      this._pendingDeepLink = this.extractDeepLinkFromUrl();

      if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
        try {
          this._barcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
        } catch (_) {
          this._barcodeDetector = null;
        }
      }
    }

    init() {
      if (window.appState && typeof window.appState.subscribe === 'function') {
        window.appState.subscribe((state, event) => {
          const evType = event && event.type;
          if (!evType || evType === 'OFFLINE_STATE_CHANGED' || evType === 'ROUTES_UPDATED' || evType === 'FLEET_UPDATED') {
            this.updateOfflineBanner();
          }
        });
      }
      this.updateOfflineBanner();
    }

    // =========================================================================
    // 1. SCHEDULED TIMETABLE MODAL
    // =========================================================================
    openTimetableModal(routeId = null, stopIdx = 0) {
      const modal = document.getElementById('timetableModal');
      if (!modal) return;

      const routes = (window.appState && window.appState.routes) || [];
      const routeSel = document.getElementById('timetableRouteSelect');
      if (routeSel) {
        if (routes.length === 0) {
          routeSel.innerHTML = '<option value="">No routes loaded</option>';
        } else {
          routeSel.innerHTML = routes.map((r) => {
            const rName = window.I18n ? window.I18n.getRouteName(r.name) : r.name;
            return `<option value="${escapeHtml(r.id)}">${escapeHtml(r.code)} — ${escapeHtml(rName)}</option>`;
          }).join('');
          const chosen = (routeId && routes.some(r => r.id === routeId))
            ? routeId
            : (window.passenger && window.passenger.selectedRouteId && routes.some(r => r.id === window.passenger.selectedRouteId))
              ? window.passenger.selectedRouteId
              : routes[0].id;
          routeSel.value = chosen;
        }
      }

      this.populateTimetableStops(stopIdx);
      this.renderTimetableBody();
      modal.classList.add('active');
      if (window.lucide) lucide.createIcons();
    }

    closeTimetableModal() {
      const modal = document.getElementById('timetableModal');
      if (modal) modal.classList.remove('active');
    }

    onTimetableRouteChange() {
      this.populateTimetableStops(0);
      this.renderTimetableBody();
    }

    onTimetableStopChange() {
      this.renderTimetableBody();
    }

    populateTimetableStops(selectedIdx = 0) {
      const routeSel = document.getElementById('timetableRouteSelect');
      const stopSel = document.getElementById('timetableStopSelect');
      if (!routeSel || !stopSel) return;

      const route = window.appState && window.appState.getRouteById(routeSel.value);
      const stops = (route && Array.isArray(route.stops)) ? route.stops : [];
      if (stops.length === 0) {
        stopSel.innerHTML = '<option value="0">Origin Terminal</option>';
        return;
      }

      const isTa = window.I18n && window.I18n.getLanguage() === 'ta';
      stopSel.innerHTML = stops.map((s, idx) => {
        const sName = window.I18n ? window.I18n.getStopName(s.name) : s.name;
        const originTag = idx === 0 ? (isTa ? ' (ஆரம்பம்)' : ' (Start)') : '';
        return `<option value="${idx}">#${idx + 1}: ${escapeHtml(sName)}${originTag}</option>`;
      }).join('');

      const safeIdx = Math.max(0, Math.min(stops.length - 1, Number(selectedIdx) || 0));
      stopSel.value = String(safeIdx);
    }

    renderTimetableBody() {
      const routeSel = document.getElementById('timetableRouteSelect');
      const stopSel = document.getElementById('timetableStopSelect');
      const content = document.getElementById('timetableContent');
      if (!routeSel || !content) return;

      const route = window.appState && window.appState.getRouteById(routeSel.value);
      const isTa = window.I18n && window.I18n.getLanguage() === 'ta';
      if (!route) {
        content.innerHTML = `<div style="text-align:center; padding:1.5rem; color:#64748b;">${isTa ? 'வழித்தடம் இல்லை' : 'No route data available.'}</div>`;
        return;
      }

      const stopIdx = stopSel ? (parseInt(stopSel.value, 10) || 0) : 0;
      const info = ScheduleHelper.getNextDepartureInfo(route, stopIdx, isTa);
      const firstStopName = (route.stops && route.stops[stopIdx])
        ? (window.I18n ? window.I18n.getStopName(route.stops[stopIdx].name) : route.stops[stopIdx].name)
        : (isTa ? 'ஆரம்ப நிறுத்தம்' : 'Route Start');

      const firstLbl = isTa ? 'முதல் பேருந்து' : 'First Bus';
      const lastLbl = isTa ? 'கடைசி பேருந்து' : 'Last Bus';
      const freqLbl = isTa ? 'பேருந்து இடைவெளி' : 'Frequency';
      const daysLbl = isTa ? 'சேவை நாட்கள்' : 'Operating Days';
      const nextLbl = isTa ? 'அடுத்த திட்டமிட்ட வருகை' : 'Next Scheduled Departure';
      const stopNote = stopIdx > 0
        ? (isTa
          ? `(${escapeHtml(firstStopName)} நிறுத்தத்திற்கு ~${info.stopOffsetMins} நிமி. பயண நேரம் சேர்க்கப்பட்டது)`
          : `(Adjusted +${info.stopOffsetMins} min estimated travel time from origin to ${escapeHtml(firstStopName)})`)
        : (isTa ? `${escapeHtml(firstStopName)} புறப்பாடு நேரங்கள்` : `Scheduled departures from ${escapeHtml(firstStopName)}`);

      const slotsHeading = isTa ? 'நாள் முழுவதும் புறப்பாடு நேரங்கள்' : 'Full Day Departure Slots';

      const slotsHtml = info.departures.map((slot) => {
        const cls = slot.isNext ? 'next-slot' : (slot.isPast ? 'past-slot' : 'future-slot');
        const badge = slot.isNext ? `<span class="slot-next-tag">${isTa ? 'அடுத்து' : 'NEXT'}</span>` : '';
        return `<div class="timetable-slot-chip ${cls}">${badge}<span>${escapeHtml(slot.label)}</span></div>`;
      }).join('');

      content.innerHTML = `
        <div class="timetable-next-banner ${info.status === 'ended' ? 'ended' : ''}">
          <div>
            <div style="font-size:0.74rem; font-weight:700; text-transform:uppercase; opacity:0.85;">${nextLbl}</div>
            <div style="font-size:1.15rem; font-weight:800; margin-top:2px;">${escapeHtml(info.statusText)}</div>
            <div style="font-size:0.78rem; margin-top:3px; opacity:0.9;">${stopNote}</div>
          </div>
          <div style="background:${escapeHtml(route.color || '#2563eb')}; color:#fff; font-weight:800; padding:6px 12px; border-radius:9999px; font-size:0.85rem; white-space:nowrap;">
            Route ${escapeHtml(route.code)}
          </div>
        </div>

        <div class="timetable-kpi-grid">
          <div class="timetable-kpi-box">
            <span class="lbl">${firstLbl}</span>
            <span class="val">${escapeHtml(info.firstBusStr)}</span>
          </div>
          <div class="timetable-kpi-box">
            <span class="lbl">${lastLbl}</span>
            <span class="val">${escapeHtml(info.lastBusStr)}</span>
          </div>
          <div class="timetable-kpi-box">
            <span class="lbl">${freqLbl}</span>
            <span class="val">${isTa ? `${info.schedule.frequencyMins} நிமிடம்` : `Every ${info.schedule.frequencyMins} min`}</span>
          </div>
          <div class="timetable-kpi-box">
            <span class="lbl">${daysLbl}</span>
            <span class="val">${escapeHtml(info.schedule.operatingDays)}</span>
          </div>
        </div>

        <div style="margin-top:1rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.5rem;">
            <span style="font-size:0.85rem; font-weight:700; color:#0f172a;">${slotsHeading} (${info.departures.length})</span>
            ${info.schedule.isEstimated ? `<span style="font-size:0.72rem; color:#64748b;">${isTa ? 'மதிப்பீட்டு அட்டவணை' : 'Standard Schedule'}</span>` : ''}
          </div>
          <div class="timetable-slots-grid">
            ${slotsHtml}
          </div>
        </div>
      `;
    }

    // =========================================================================
    // 2. QR CODE SCANNER, PAYLOAD PARSER & DEEP-LINK NAVIGATION
    // =========================================================================
    extractDeepLinkFromUrl() {
      try {
        const params = new URLSearchParams(window.location.search || '');
        const rawQr = params.get('qr');
        if (rawQr) return this.parseQrPayload(rawQr);

        const busParam = params.get('bus');
        const stopParam = params.get('stop') || params.get('stopName');
        const stopIdParam = params.get('stopId');
        const routeParam = params.get('route');

        if (busParam) return { type: 'bus', value: busParam };
        if (stopParam) return { type: 'stop', value: stopParam };
        if (stopIdParam) return { type: 'stopId', value: stopIdParam };
        if (routeParam) return { type: 'route', value: routeParam };
      } catch (_) {}
      return null;
    }

    hasPassengerDeepLink() {
      return Boolean(this._pendingDeepLink);
    }

    async consumePendingDeepLink() {
      const target = this._pendingDeepLink;
      if (!target) return false;
      this._pendingDeepLink = null;

      if (window.appState && window.appState.readyPromise) {
        try {
          await window.appState.readyPromise;
        } catch (_) {}
      }

      // Clean URL query params without reloading page so browser refresh won't trap user
      try {
        if (window.history && typeof window.history.replaceState === 'function') {
          const cleanUrl = window.location.pathname || '/';
          window.history.replaceState({}, document.title, cleanUrl);
        }
      } catch (_) {}

      return this.applyParsedQrTarget(target, true);
    }

    parseQrPayload(rawText) {
      const text = String(rawText || '').trim();
      if (!text) return null;

      // 1. JSON payload check
      if (text.startsWith('{') && text.endsWith('}')) {
        try {
          const obj = JSON.parse(text);
          if (obj.busId || obj.bus) return { type: 'bus', value: String(obj.busId || obj.bus) };
          if (obj.stopName || obj.stop) return { type: 'stop', value: String(obj.stopName || obj.stop) };
          if (obj.stopId) return { type: 'stopId', value: String(obj.stopId) };
          if (obj.routeId || obj.route) return { type: 'route', value: String(obj.routeId || obj.route) };
        } catch (_) {}
      }

      // 2. HTTP(S) URL with query params (?bus=..., ?stop=..., ?route=...)
      if (/^https?:\/\//i.test(text) || text.startsWith('/') || text.includes('?')) {
        try {
          const parsedUrl = new URL(text, window.location.origin);
          const p = parsedUrl.searchParams;
          if (p.get('qr')) return this.parseQrPayload(p.get('qr'));
          if (p.get('bus')) return { type: 'bus', value: p.get('bus') };
          if (p.get('stop') || p.get('stopName')) return { type: 'stop', value: p.get('stop') || p.get('stopName') };
          if (p.get('stopId')) return { type: 'stopId', value: p.get('stopId') };
          if (p.get('route')) return { type: 'route', value: p.get('route') };
        } catch (_) {}
      }

      // 3. Prefixed custom formats (nellai72:bus:BUS-1, BUS:1, STOP:New Bus Stand, ROUTE:1)
      const lower = text.toLowerCase();
      if (lower.startsWith('nellai72:')) {
        const parts = text.split(':');
        if (parts.length >= 3) {
          const kind = parts[1].toLowerCase();
          const val = parts.slice(2).join(':').trim();
          if (kind === 'bus') return { type: 'bus', value: val };
          if (kind === 'stop') return { type: 'stop', value: val };
          if (kind === 'stopid') return { type: 'stopId', value: val };
          if (kind === 'route') return { type: 'route', value: val };
        }
      }
      if (/^bus[:\s-]+/i.test(text) && !/^bus\s+stand/i.test(text)) {
        return { type: 'bus', value: text.replace(/^bus[:\s-]+/i, '').trim() };
      }
      if (/^stop[:\s-]+/i.test(text)) {
        return { type: 'stop', value: text.replace(/^stop[:\s-]+/i, '').trim() };
      }
      if (/^route[:\s-]+/i.test(text)) {
        return { type: 'route', value: text.replace(/^route[:\s-]+/i, '').trim() };
      }

      // 4. Bare text: try matching an existing bus ID/number first, then stop name, then route code
      return { type: 'auto', value: text };
    }

    resolveBus(query) {
      const q = String(query || '').trim().toLowerCase();
      const buses = (window.appState && window.appState.buses) || [];
      return buses.find((b) =>
        String(b.id || '').toLowerCase() === q ||
        String(b.busNumber || '').toLowerCase() === q ||
        String(b.regNumber || '').replace(/\s+/g, '').toLowerCase() === q.replace(/\s+/g, '') ||
        `bus-${String(b.busNumber || '').toLowerCase()}` === q
      ) || null;
    }

    resolveStopName(query, byId = false) {
      const q = String(query || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const routes = (window.appState && window.appState.routes) || [];
      if (byId) {
        for (const r of routes) {
          const found = (r.stops || []).find(s => String(s.id || '').toLowerCase() === q);
          if (found) return found.name;
        }
      }
      // Exact match first, then partial contains match
      for (const r of routes) {
        const exact = (r.stops || []).find(s => String(s.name || '').trim().toLowerCase().replace(/\s+/g, ' ') === q);
        if (exact) return exact.name;
      }
      for (const r of routes) {
        const partial = (r.stops || []).find(s => String(s.name || '').toLowerCase().includes(q));
        if (partial) return partial.name;
      }
      return null;
    }

    resolveRoute(query) {
      const q = String(query || '').trim().toLowerCase();
      const routes = (window.appState && window.appState.routes) || [];
      return routes.find(r =>
        String(r.id || '').toLowerCase() === q ||
        String(r.code || '').toLowerCase() === q ||
        String(r.name || '').toLowerCase().includes(q)
      ) || null;
    }

    applyParsedQrTarget(parsed, silentNotFound = false) {
      if (!parsed || !parsed.value) return false;
      const val = parsed.value;
      const isTa = window.I18n && window.I18n.getLanguage() === 'ta';

      let targetBus = null;
      let targetStopName = null;
      let targetRoute = null;

      if (parsed.type === 'bus') {
        targetBus = this.resolveBus(val);
      } else if (parsed.type === 'stop') {
        targetStopName = this.resolveStopName(val, false);
      } else if (parsed.type === 'stopId') {
        targetStopName = this.resolveStopName(val, true);
      } else if (parsed.type === 'route') {
        targetRoute = this.resolveRoute(val);
      } else {
        targetBus = this.resolveBus(val);
        if (!targetBus) targetStopName = this.resolveStopName(val, false);
        if (!targetBus && !targetStopName) targetRoute = this.resolveRoute(val);
      }

      if (targetBus && window.passenger) {
        window.passenger.trackSelectedBus(targetBus.id);
        if (window.app) {
          const msg = isTa
            ? `QR ஸ்கேன்: பேருந்து ${targetBus.busNumber} நேரலை கண்காணிப்பு திறக்கப்பட்டது`
            : `QR Verified: Tracking BUS ${targetBus.busNumber}`;
          window.app.showToast(msg, 'success');
        }
        return true;
      }

      if (targetStopName && window.passenger) {
        if (window.app && window.app.currentPortal !== 'passenger') {
          window.app.navigate('passenger');
        }
        window.passenger.switchMode('stopToStop');
        window.passenger.globalBoardingStopName = targetStopName;
        window.passenger.globalDestStopName = '';
        const boardSel = document.getElementById('globalBoardingSelect');
        if (boardSel) {
          window.passenger.populateGlobalStops();
          boardSel.value = targetStopName;
        }
        window.passenger.onGlobalBoardingChanged();
        const target = document.getElementById('priorityBusesContainer') || document.getElementById('selectedStopNameDisplay');
        if (target) {
          setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
        }
        if (window.app) {
          const disp = window.I18n ? window.I18n.getStopName(targetStopName) : targetStopName;
          const msg = isTa
            ? `QR நிறுத்தம்: "${disp}"-க்கான பேருந்துகள் காட்டப்படுகின்றன`
            : `QR Stop Matched: Showing buses for "${disp}"`;
          window.app.showToast(msg, 'success');
        }
        return true;
      }

      if (targetRoute && window.passenger) {
        if (window.app && window.app.currentPortal !== 'passenger') {
          window.app.navigate('passenger');
        }
        window.passenger.switchMode('routesTable');
        window.passenger.selectRouteFromTable(targetRoute.id);
        if (window.app) {
          window.app.showToast(`QR Route Matched: Route ${targetRoute.code} - ${targetRoute.name}`, 'success');
        }
        return true;
      }

      if (!silentNotFound && window.app) {
        window.app.showToast(
          isTa ? `QR தகவலுக்குப் பொருந்தும் பேருந்து/நிறுத்தம் இல்லை (${val})` : `No matching bus or stop found for QR code "${val}"`,
          'error'
        );
      }
      return false;
    }

    openQrScanner() {
      const modal = document.getElementById('qrScannerModal');
      if (!modal) return;
      modal.classList.add('active');

      const manualInput = document.getElementById('qrManualInput');
      if (manualInput) manualInput.value = '';
      this.setQrStatus('');
      this.populateQuickSampleQrChips();
      this.startQrCamera();
      if (window.lucide) lucide.createIcons();
    }

    closeQrScanner() {
      this.stopQrCamera();
      const modal = document.getElementById('qrScannerModal');
      if (modal) modal.classList.remove('active');
    }

    setQrStatus(msg, isError = false) {
      const el = document.getElementById('qrScannerStatus');
      if (!el) return;
      if (!msg) {
        el.style.display = 'none';
        el.textContent = '';
        return;
      }
      el.style.display = 'block';
      el.textContent = msg;
      el.style.color = isError ? '#b91c1c' : '#065f46';
      el.style.background = isError ? '#fef2f2' : '#ecfdf5';
      el.style.borderColor = isError ? '#fecaca' : '#a7f3d0';
    }

    async startQrCamera() {
      this.stopQrCamera();
      const video = document.getElementById('qrScannerVideo');
      const fallbackBox = document.getElementById('qrCameraFallbackMsg');
      const isTa = window.I18n && window.I18n.getLanguage() === 'ta';

      if (!video || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (fallbackBox) {
          fallbackBox.style.display = 'flex';
          fallbackBox.textContent = isTa
            ? 'கேமரா நேரடியாக கிடைக்கவில்லை. கீழே QR புகைப்படத்தைப் பதிவேற்றவும் அல்லது பேருந்து/நிறுத்தத்தைத் தேர்வு செய்யவும்.'
            : 'Camera preview is unavailable in this browser context. Upload a QR photo or test a code below.';
        }
        return;
      }

      if (fallbackBox) fallbackBox.style.display = 'none';

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: this._facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false
        });
        this._qrStream = stream;
        video.srcObject = stream;
        await video.play();
        this._qrScanActive = true;
        this.scanVideoLoop();
      } catch (err) {
        console.warn('Camera permission/init notice:', err);
        if (fallbackBox) {
          fallbackBox.style.display = 'flex';
          fallbackBox.textContent = isTa
            ? 'கேமரா அனுமதி மறுக்கப்பட்டது அல்லது கேமரா இல்லை. QR படத்தைப் பதிவேற்றவும் அல்லது கீழே குறியீட்டை உள்ளிடவும்.'
            : 'Camera access denied or no webcam found. Upload a QR image or type Bus # / Stop Name below.';
        }
      }
    }

    stopQrCamera() {
      this._qrScanActive = false;
      if (this._qrScanRaf) {
        cancelAnimationFrame(this._qrScanRaf);
        this._qrScanRaf = null;
      }
      if (this._qrStream) {
        this._qrStream.getTracks().forEach((t) => t.stop());
        this._qrStream = null;
      }
      const video = document.getElementById('qrScannerVideo');
      if (video) {
        video.pause();
        video.srcObject = null;
      }
    }

    switchQrCamera() {
      this._facingMode = this._facingMode === 'environment' ? 'user' : 'environment';
      this.startQrCamera();
    }

    async decodeCanvasQr(canvas, ctx) {
      if (this._barcodeDetector) {
        try {
          const detected = await this._barcodeDetector.detect(canvas);
          if (detected && detected.length > 0 && detected[0].rawValue) {
            return detected[0].rawValue;
          }
        } catch (_) {}
      }
      if (typeof window.jsQR === 'function') {
        try {
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = window.jsQR(imgData.data, imgData.width, imgData.height, {
            inversionAttempts: 'attemptBoth'
          });
          if (decoded && decoded.data) {
            return decoded.data;
          }
        } catch (_) {}
      }
      return null;
    }

    scanVideoLoop() {
      if (!this._qrScanActive) return;
      const video = document.getElementById('qrScannerVideo');
      const canvas = document.getElementById('qrScannerCanvas');
      if (!video || !canvas) return;

      if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
        const targetWidth = Math.min(640, video.videoWidth);
        const scale = targetWidth / video.videoWidth;
        canvas.width = targetWidth;
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          this.decodeCanvasQr(canvas, ctx).then((raw) => {
            if (raw && this._qrScanActive) {
              this.onQrDecoded(raw);
            } else if (this._qrScanActive) {
              this._qrScanRaf = requestAnimationFrame(() => this.scanVideoLoop());
            }
          });
          return;
        }
      }
      this._qrScanRaf = requestAnimationFrame(() => this.scanVideoLoop());
    }

    async scanQrImageFile(inputEl) {
      const file = inputEl && inputEl.files && inputEl.files[0];
      if (!file) return;
      const isTa = window.I18n && window.I18n.getLanguage() === 'ta';
      try {
        const img = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = reject;
            image.src = reader.result;
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });

        const canvas = document.getElementById('qrScannerCanvas') || document.createElement('canvas');
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const raw = await this.decodeCanvasQr(canvas, ctx);
        if (raw) {
          this.onQrDecoded(raw);
        } else {
          this.setQrStatus(
            isTa ? 'படத்தில் தெளிவான QR குறியீடு கண்டறியப்படவில்லை.' : 'No readable QR code found in the uploaded image.',
            true
          );
        }
      } catch (err) {
        this.setQrStatus(isTa ? 'படத்தை படிக்க முடியவில்லை.' : 'Could not decode image file.', true);
      } finally {
        if (inputEl) inputEl.value = '';
      }
    }

    playScanBeep() {
      try {
        if (navigator.vibrate) navigator.vibrate(70);
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
        osc.start();
        osc.stop(ctx.currentTime + 0.16);
      } catch (_) {}
    }

    onQrDecoded(rawText) {
      const parsed = this.parseQrPayload(rawText);
      const ok = this.applyParsedQrTarget(parsed, false);
      if (ok) {
        this.playScanBeep();
        this.closeQrScanner();
      } else {
        this.setQrStatus(`Scanned "${rawText}", but no matching stop or bus was found.`, true);
      }
    }

    handleManualQrSubmit(event) {
      if (event) event.preventDefault();
      const input = document.getElementById('qrManualInput');
      const val = input ? input.value.trim() : '';
      if (!val) return;
      this.onQrDecoded(val);
    }

    populateQuickSampleQrChips() {
      const wrap = document.getElementById('qrQuickChips');
      if (!wrap) return;
      const buses = ((window.appState && window.appState.buses) || []).slice(0, 3);
      const uniqueStops = (window.passenger && typeof window.passenger.getAllUniqueStops === 'function')
        ? window.passenger.getAllUniqueStops().slice(0, 3)
        : [];

      const busChips = buses.map((b) =>
        `<button type="button" class="btn btn-xs btn-outline qr-quick-chip" onclick="passengerTools.openQrPosterModal('bus', '${escapeHtml(b.id)}')">🚌 BUS ${escapeHtml(b.busNumber)} QR</button>`
      ).join('');
      const stopChips = uniqueStops.map((s) =>
        `<button type="button" class="btn btn-xs btn-outline qr-quick-chip" onclick="passengerTools.openQrPosterModal('stop', '${escapeHtml(s.name)}')">📍 ${escapeHtml(s.name)} QR</button>`
      ).join('');

      wrap.innerHTML = busChips + stopChips;
    }

    // =========================================================================
    // 2B. PRINTABLE / DOWNLOADABLE QR POSTER GENERATOR (STOPS & INSIDE BUS)
    // =========================================================================
    openQrPosterModal(mode = 'stop', targetId = null) {
      const modal = document.getElementById('qrPosterModal');
      if (!modal) return;
      this.stopQrCamera();

      const typeSel = document.getElementById('qrPosterTypeSelect');
      if (typeSel) typeSel.value = (mode === 'bus' ? 'bus' : 'stop');

      this.populateQrPosterTargets(targetId);
      this.renderQrPoster();
      modal.classList.add('active');
      if (window.lucide) lucide.createIcons();
    }

    closeQrPosterModal() {
      const modal = document.getElementById('qrPosterModal');
      if (modal) modal.classList.remove('active');
    }

    onQrPosterTypeChanged() {
      this.populateQrPosterTargets();
      this.renderQrPoster();
    }

    onQrPosterTargetChanged() {
      this.renderQrPoster();
    }

    populateQrPosterTargets(preferredVal = null) {
      const typeSel = document.getElementById('qrPosterTypeSelect');
      const targetSel = document.getElementById('qrPosterTargetSelect');
      if (!typeSel || !targetSel) return;

      const kind = typeSel.value;
      if (kind === 'bus') {
        const buses = (window.appState && window.appState.buses) || [];
        targetSel.innerHTML = buses.map((b) =>
          `<option value="${escapeHtml(b.id)}">BUS ${escapeHtml(b.busNumber)} (${escapeHtml(b.regNumber || b.BusName || '')})</option>`
        ).join('');
        if (preferredVal && buses.some(b => b.id === preferredVal)) {
          targetSel.value = preferredVal;
        }
      } else {
        const stops = (window.passenger && typeof window.passenger.getAllUniqueStops === 'function')
          ? window.passenger.getAllUniqueStops()
          : [];
        targetSel.innerHTML = stops.map((s) =>
          `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`
        ).join('');
        if (preferredVal) {
          const match = stops.find(s => s.name.toLowerCase() === String(preferredVal).toLowerCase());
          if (match) targetSel.value = match.name;
        }
      }
    }

    getQrPosterPayloadInfo() {
      const typeSel = document.getElementById('qrPosterTypeSelect');
      const targetSel = document.getElementById('qrPosterTargetSelect');
      const kind = typeSel ? typeSel.value : 'stop';
      const val = targetSel ? targetSel.value : '';
      const baseOrigin = (typeof window !== 'undefined' && window.location && /^https?:/i.test(window.location.origin))
        ? window.location.origin
        : 'https://nellai72.app';

      if (kind === 'bus') {
        const bus = this.resolveBus(val);
        const label = bus ? `BUS ${bus.busNumber}` : val;
        const route = bus && window.appState ? window.appState.getRouteById(bus.routeId) : null;
        const sub = route ? `${route.code} • ${route.name}` : (bus ? (bus.regNumber || 'Inside Bus Live Tracker') : '');
        const url = `${baseOrigin}/passenger?bus=${encodeURIComponent(val)}`;
        return { kind, val, label, sub, url };
      }

      const url = `${baseOrigin}/passenger?stop=${encodeURIComponent(val)}`;
      return {
        kind: 'stop',
        val,
        label: val || 'Bus Stop',
        sub: 'Scan to check Live Buses & ETA at this Bus Stop',
        url
      };
    }

    renderQrPoster() {
      const canvas = document.getElementById('qrPosterCanvas');
      const titleEl = document.getElementById('qrPosterPreviewTitle');
      const subEl = document.getElementById('qrPosterPreviewSub');
      const urlEl = document.getElementById('qrPosterPreviewUrl');
      if (!canvas) return;

      const info = this.getQrPosterPayloadInfo();
      if (titleEl) titleEl.textContent = info.kind === 'bus' ? `Inside Bus Sticker • ${info.label}` : `Bus Stop QR Board • ${info.label}`;
      if (subEl) subEl.textContent = info.sub;
      if (urlEl) urlEl.textContent = info.url;

      if (typeof window.qrcode !== 'function') return;
      const qr = window.qrcode(0, 'M');
      qr.addData(info.url);
      qr.make();

      const count = qr.getModuleCount();
      const cellSize = Math.max(5, Math.floor(220 / count));
      const margin = 16;
      const size = count * cellSize + margin * 2;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#0f172a';
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(margin + c * cellSize, margin + r * cellSize, cellSize, cellSize);
          }
        }
      }
    }

    downloadQrPng() {
      const canvas = document.getElementById('qrPosterCanvas');
      if (!canvas) return;
      const info = this.getQrPosterPayloadInfo();
      const safeName = (info.label || 'nellai72-qr').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
      const link = document.createElement('a');
      link.download = `nellai72-${info.kind}-${safeName}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      if (window.app) window.app.showToast('QR Code PNG downloaded!', 'success');
    }

    testPosterQrInApp() {
      const info = this.getQrPosterPayloadInfo();
      this.closeQrPosterModal();
      this.onQrDecoded(info.url);
    }

    // =========================================================================
    // 3. OFFLINE MODE BANNER & CACHED ROUTES / STOPS / FARE TABLE VIEWER
    // =========================================================================
    updateOfflineBanner() {
      const banner = document.getElementById('passengerOfflineBanner');
      if (!banner || !window.appState) return;

      const summary = window.appState.getOfflineCacheSummary();
      const isTa = window.I18n && window.I18n.getLanguage() === 'ta';
      const isOffline = Boolean(window.appState.isOffline || (typeof navigator !== 'undefined' && navigator.onLine === false));

      if (!isOffline && !window.appState.isUsingCachedData) {
        banner.style.display = 'none';
        return;
      }

      const lastTime = summary.savedAt
        ? new Date(summary.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : (isTa ? 'சேமிக்கப்பட்ட தகவல்' : 'Bundled Cache');

      const title = isTa
        ? 'ஆஃப்லைன் பயன்முறை — இணையம் இல்லை'
        : 'Offline Mode Active — Live GPS Paused';
      const desc = isTa
        ? `${summary.routeCount} வழித்தடங்கள், ${summary.stopCount} நிறுத்தங்கள், அட்டவணை மற்றும் கட்டணப் பட்டியல் ஆஃப்லைனில் தயாராக உள்ளது (கடைசி சேமிப்பு: ${lastTime}).`
        : `${summary.routeCount} Routes, ${summary.stopCount} Stops, Timetables & Fare Table cached offline (Last synced: ${lastTime}).`;
      const btnText = isTa ? 'கட்டணம் & அட்டவணை காண்க' : 'Offline Fares & Routes';

      banner.style.display = 'flex';
      banner.innerHTML = `
        <div class="offline-banner-left">
          <div class="offline-banner-icon"><i data-lucide="wifi-off"></i></div>
          <div>
            <div class="offline-banner-title">${escapeHtml(title)}</div>
            <div class="offline-banner-desc">${escapeHtml(desc)}</div>
          </div>
        </div>
        <button type="button" class="btn btn-sm btn-primary" onclick="passengerTools.openOfflineModeModal()">
          <i data-lucide="database"></i> ${escapeHtml(btnText)}
        </button>
      `;
      if (window.lucide) lucide.createIcons();
    }

    async syncOfflineNow() {
      const isTa = window.I18n && window.I18n.getLanguage() === 'ta';
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (window.app) {
          window.app.showToast(
            isTa ? 'இணைய இணைப்பு இல்லை. இணைப்பு வந்ததும் மீண்டும் முயற்சிக்கவும்.' : 'Currently offline. Reconnect internet to refresh cache.',
            'error'
          );
        }
        return;
      }
      const ok = window.appState && await window.appState.syncOfflineCacheNow();
      this.renderOfflineModeModalBody();
      this.updateOfflineBanner();
      if (window.app) {
        window.app.showToast(
          ok
            ? (isTa ? 'வழித்தடங்கள், நிறுத்தங்கள் & கட்டண விவரங்கள் ஆஃப்லைனுக்காக சேமிக்கப்பட்டது!' : 'Routes, Stops, Schedules & Fare Table synced for Offline use!')
            : (isTa ? 'புதுப்பித்தல் தோல்வியடைந்தது; உள்ளூர் சேமிப்பு தொடர்கிறது.' : 'Server unreachable; keeping existing cached transit data.'),
          ok ? 'success' : 'info'
        );
      }
    }

    openOfflineModeModal(routeId = null) {
      const modal = document.getElementById('offlineCacheModal');
      if (!modal) return;

      const routes = (window.appState && window.appState.routes) || [];
      const routeSel = document.getElementById('offlineRouteSelect');
      if (routeSel) {
        routeSel.innerHTML = routes.map((r) => {
          const rName = window.I18n ? window.I18n.getRouteName(r.name) : r.name;
          return `<option value="${escapeHtml(r.id)}">${escapeHtml(r.code)} — ${escapeHtml(rName)}</option>`;
        }).join('');
        const targetRouteId = (routeId && routes.some(r => r.id === routeId))
          ? routeId
          : (window.passenger && window.passenger.selectedRouteId && routes.some(r => r.id === window.passenger.selectedRouteId))
            ? window.passenger.selectedRouteId
            : (routes[0] ? routes[0].id : '');
        if (targetRouteId) routeSel.value = targetRouteId;
      }

      this.populateOfflineBoardingStops();
      this.renderOfflineModeModalBody();
      modal.classList.add('active');
      if (window.lucide) lucide.createIcons();
    }

    closeOfflineModeModal() {
      const modal = document.getElementById('offlineCacheModal');
      if (modal) modal.classList.remove('active');
    }

    onOfflineRouteChanged() {
      this.populateOfflineBoardingStops();
      this.renderOfflineModeModalBody();
    }

    onOfflineStopChanged() {
      this.renderOfflineModeModalBody();
    }

    populateOfflineBoardingStops() {
      const routeSel = document.getElementById('offlineRouteSelect');
      const stopSel = document.getElementById('offlineBoardingStopSelect');
      if (!routeSel || !stopSel) return;

      const route = window.appState && window.appState.getRouteById(routeSel.value);
      const stops = (route && Array.isArray(route.stops)) ? route.stops : [];
      if (stops.length < 1) {
        stopSel.innerHTML = '<option value="">No stops</option>';
        return;
      }

      const selectableStops = stops.length > 1 ? stops.slice(0, -1) : stops;
      stopSel.innerHTML = selectableStops.map((s, idx) => {
        const sName = window.I18n ? window.I18n.getStopName(s.name) : s.name;
        return `<option value="${escapeHtml(s.id)}">#${idx + 1}: ${escapeHtml(sName)}</option>`;
      }).join('');
    }

    renderOfflineModeModalBody() {
      const statusBox = document.getElementById('offlineCacheStatusCard');
      const bodyBox = document.getElementById('offlineFareTableBody');
      const routeSel = document.getElementById('offlineRouteSelect');
      const stopSel = document.getElementById('offlineBoardingStopSelect');
      if (!statusBox || !bodyBox || !window.appState) return;

      const isTa = window.I18n && window.I18n.getLanguage() === 'ta';
      const summary = window.appState.getOfflineCacheSummary();
      const isOnline = typeof navigator === 'undefined' ? !window.appState.isOffline : (navigator.onLine !== false && !window.appState.isOffline);
      const syncLabel = summary.savedAt
        ? new Date(summary.savedAt).toLocaleString([], { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' })
        : (isTa ? 'இப்போது' : 'Bundled Local Copy');

      statusBox.innerHTML = `
        <div class="offline-status-grid">
          <div class="offline-stat-pill">
            <span class="lbl">${isTa ? 'இணைப்பு நிலை' : 'Network'}</span>
            <span class="val" style="color:${isOnline ? '#059669' : '#d97706'};">
              ${isOnline ? (isTa ? '🟢 ஆன்லைன்' : '🟢 Online') : (isTa ? '🟠 ஆஃப்லைன்' : '🟠 Offline Cached')}
            </span>
          </div>
          <div class="offline-stat-pill">
            <span class="lbl">${isTa ? 'வழித்தடங்கள்' : 'Cached Routes'}</span>
            <span class="val">${summary.routeCount}</span>
          </div>
          <div class="offline-stat-pill">
            <span class="lbl">${isTa ? 'நிறுத்தங்கள்' : 'Cached Stops'}</span>
            <span class="val">${summary.stopCount}</span>
          </div>
          <div class="offline-stat-pill">
            <span class="lbl">${isTa ? 'கடைசி சேமிப்பு' : 'Last Synced'}</span>
            <span class="val" style="font-size:0.8rem;">${escapeHtml(syncLabel)}</span>
          </div>
        </div>
      `;

      const route = routeSel ? window.appState.getRouteById(routeSel.value) : null;
      if (!route || !Array.isArray(route.stops) || route.stops.length === 0) {
        bodyBox.innerHTML = `<div style="padding:1.5rem; text-align:center; color:#64748b;">${isTa ? 'நிறுத்த விவரங்கள் இல்லை.' : 'No cached stops on this route.'}</div>`;
        return;
      }

      const boardId = (stopSel && stopSel.value) || route.stops[0].id;
      const boardIdx = Math.max(0, route.stops.findIndex(s => s.id === boardId));
      const boardStop = route.stops[boardIdx];
      const destStops = route.stops.slice(boardIdx + 1);
      const gender = window.passenger ? window.passenger.gender : (localStorage.getItem('citybus_passenger_gender') || 'male');
      const routeBuses = window.appState.getBusesForRoute(route.id) || [];
      const hasVetri = routeBuses.some(b => b.isVetriPayanam);
      const isFemaleFree = gender === 'female' && hasVetri;

      const scheduleHtml = ScheduleHelper.renderInlineCard(route, boardIdx, isTa);

      const boardDisp = window.I18n ? window.I18n.getStopName(boardStop.name) : boardStop.name;
      const fareRowsHtml = destStops.length === 0
        ? `<tr><td colspan="4" style="text-align:center; color:#64748b; padding:1rem;">${isTa ? 'இறுதி நிறுத்தம்' : 'Final stop on route'}</td></tr>`
        : destStops.map((dest, offset) => {
          const destDisp = window.I18n ? window.I18n.getStopName(dest.name) : dest.name;
          const fare = (window.passenger && typeof window.passenger.getFare === 'function')
            ? window.passenger.getFare(route, boardStop.id, dest.id)
            : 5;
          const fareText = isFemaleFree
            ? `<span style="color:#059669; font-weight:800;">${isTa ? '₹0 (இலவசம்)' : '₹0 FREE'}</span>`
            : `<span style="color:#0f172a; font-weight:800;">₹${fare}</span>`;
          const minsEst = (offset + 1) * 3;
          return `
            <tr>
              <td><strong>#${boardIdx + offset + 2}</strong></td>
              <td>${escapeHtml(destDisp)}</td>
              <td style="text-align:center; color:#64748b;">~${minsEst} min</td>
              <td style="text-align:right;">${fareText}</td>
            </tr>
          `;
        }).join('');

      bodyBox.innerHTML = `
        ${scheduleHtml}
        <div class="offline-fare-header-note">
          <span>
            ${isTa ? 'புறப்படும் நிறுத்தம்:' : 'Boarding from:'} <strong>${escapeHtml(boardDisp)}</strong>
            ${isFemaleFree ? ` • <span style="color:#db2777; font-weight:700;">${isTa ? 'வெற்றிப் பயணம் (மகளிர் இலவசம்)' : 'Vetri Payanam Eligible'}</span>` : ''}
          </span>
          <button type="button" class="btn btn-xs btn-outline" onclick="passengerTools.openQrPosterModal('stop', '${escapeHtml(boardStop.name)}')">
            <i data-lucide="qr-code" style="width:12px;height:12px;"></i> ${isTa ? 'நிறுத்த QR' : 'Stop QR'}
          </button>
        </div>
        <div class="eta-table-responsive" style="max-height: 270px;">
          <table class="eta-table offline-fare-table">
            <thead>
              <tr>
                <th>#</th>
                <th>${isTa ? 'இறங்கும் நிறுத்தம்' : 'Destination Stop'}</th>
                <th style="text-align:center;">${isTa ? 'பயண நேரம்' : 'Est. Ride'}</th>
                <th style="text-align:right;">${isTa ? 'கட்டணம்' : 'Fare'}</th>
              </tr>
            </thead>
            <tbody>${fareRowsHtml}</tbody>
          </table>
        </div>
      `;
      if (window.lucide) lucide.createIcons();
    }
  }

  window.passengerTools = new PassengerToolsController();
  document.addEventListener('DOMContentLoaded', () => {
    window.passengerTools.init();
  });
})();
