/**
 * passenger-tools.js
 * Implements Scheduled Timetable Engine (First Bus, Last Bus, Frequency & Next Departure)
 * for Nellai72 Passenger Portal.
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
      const statusPillBg = info.status === 'ended' ? '#fef2f2' : 'var(--theme-soft-bg, #eff6ff)';
      const statusPillColor = info.status === 'ended' ? '#b91c1c' : 'var(--theme-accent-strong, #1d4ed8)';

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
  }

  window.passengerTools = new PassengerToolsController();
})();
