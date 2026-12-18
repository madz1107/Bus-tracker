/**
 * Nellai72 City Bus Live Tracking - PWA & Install Manager
 * Handles Service Worker lifecycle, beforeinstallprompt event,
 * native-feel UI integration, and iOS Add to Home Screen guide.
 */

class PWAManager {
  constructor() {
    this.deferredPrompt = null;
    this.isInstalled = false;
    this.isStandalone = this.checkIsStandalone();
    this.init();
  }

  checkIsStandalone() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true ||
      document.referrer.includes('android-app://')
    );
  }

  isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  }

  init() {
    // 1. Register Service Worker
    this.registerServiceWorker();

    // 2. Listen for BeforeInstallPrompt (Chrome, Edge, Samsung Internet, Android)
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e;
      this.showInstallUI(true);
    });

    // 3. Listen for App Installed event
    window.addEventListener('appinstalled', () => {
      this.isInstalled = true;
      this.deferredPrompt = null;
      this.showInstallUI(false);
      if (window.app && typeof window.app.showToast === 'function') {
        window.app.showToast('Nellai72 installed! Launch anytime from your home screen.', 'success');
      }
    });

    // 4. On load, if already standalone, hide install UI
    document.addEventListener('DOMContentLoaded', () => {
      if (this.isStandalone) {
        this.showInstallUI(false);
      } else if (this.isIOS()) {
        // Show iOS install button if on mobile Safari
        this.showInstallUI(true);
      }
    });
  }

  registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        const hadController = Boolean(navigator.serviceWorker.controller);
        let refreshing = false;

        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (!hadController || refreshing) return;
          try {
            const lastReload = Number(sessionStorage.getItem('nellai_sw_reloaded_at') || 0);
            if (Date.now() - lastReload < 10000) return;
            sessionStorage.setItem('nellai_sw_reloaded_at', String(Date.now()));
          } catch (_) {}
          refreshing = true;
          window.location.reload();
        });

        navigator.serviceWorker
          .register('/sw.js', { updateViaCache: 'none' })
          .then((reg) => {
            console.log('✅ Nellai72 Service Worker registered successfully (scope: ' + reg.scope + ')');
            reg.update().catch(() => {});

            // Re-check for new deployments when user returns to app on mobile or laptop
            document.addEventListener('visibilitychange', () => {
              if (document.visibilityState === 'visible') {
                reg.update().catch(() => {});
              }
            });

            reg.onupdatefound = () => {
              const installingWorker = reg.installing;
              if (installingWorker) {
                installingWorker.onstatechange = () => {
                  if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
                    console.log('🔄 New Nellai72 update available. Auto-activating...');
                  }
                };
              }
            };
          })
          .catch((err) => {
            console.warn('Service Worker registration skipped or failed:', err);
          });
      });
    }
  }

  showInstallUI(show) {
    if (this.isStandalone) show = false;

    // Header Install Button
    const headerBtn = document.getElementById('pwaInstallBtn');
    if (headerBtn) {
      headerBtn.style.display = show ? 'inline-flex' : 'none';
    }

    // Login screen install banner (if present)
    const loginBanner = document.getElementById('pwaLoginInstallBanner');
    if (loginBanner) {
      loginBanner.style.display = show ? 'flex' : 'none';
    }

    // Floating Mobile Install Action Bar (if present)
    const mobileBar = document.getElementById('pwaMobileInstallBar');
    if (mobileBar) {
      mobileBar.style.display = show ? 'flex' : 'none';
    }

    if (window.lucide) lucide.createIcons();
  }

  async promptInstall() {
    // 1. Android / Chrome / Edge standard flow
    if (this.deferredPrompt) {
      this.deferredPrompt.prompt();
      const choiceResult = await this.deferredPrompt.userChoice;
      if (choiceResult && choiceResult.outcome === 'accepted') {
        console.log('User accepted the PWA install prompt');
        this.showInstallUI(false);
      } else {
        console.log('User dismissed the PWA install prompt');
      }
      this.deferredPrompt = null;
      return;
    }

    // 2. iOS Safari instructions modal
    if (this.isIOS()) {
      this.showIOSInstallModal();
      return;
    }

    // 3. Fallback / Already installed or Desktop instruction
    if (this.isStandalone) {
      if (window.app) window.app.showToast('Nellai72 is already running as an installed Web App!', 'info');
      return;
    }

    if (window.app) {
      window.app.showToast('To install: Tap your browser menu (⋮ or Share) and select "Add to Home screen" / "Install App"', 'info');
    }
  }

  getPortalAppName() {
    const portal = (window.app && window.app.appFlavor) || window.APP_FLAVOR;
    if (portal === 'Bus') return 'Nellai72 Bus';
    if (portal === 'admin') return 'Nellai72 Admin';
    return 'Nellai72';
  }

  showIOSInstallModal() {
    const appName = this.getPortalAppName();
    let modal = document.getElementById('pwaIosModal');
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'pwaIosModal';
    modal.className = 'modal-overlay active';
    modal.innerHTML = `
      <div class="modal-card" style="max-width: 380px; text-align: center; padding: 1.5rem;">
        <div style="width: 56px; height: 56px; margin: 0 auto 12px; background: var(--theme-soft-bg, #eff6ff); border-radius: 16px; display: flex; align-items: center; justify-content: center; color: var(--theme-accent, #2563eb);">
          <i data-lucide="download" style="width: 28px; height: 28px;"></i>
        </div>
        <h3 style="margin: 0 0 8px; font-size: 1.15rem; color: #0f172a;">Install ${appName} on iPhone</h3>
        <p style="font-size: 0.88rem; color: #64748b; margin-bottom: 16px; line-height: 1.4;">
          Install this app to your home screen for instant live bus tracking and full-screen experience:
        </p>
        <div style="background: #f8fafc; border-radius: 10px; padding: 12px; text-align: left; font-size: 0.84rem; color: #334155; margin-bottom: 16px; display: flex; flex-direction: column; gap: 8px;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-weight: 700; background: var(--theme-accent, #2563eb); color: #fff; width: 20px; height: 20px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 0.75rem;">1</span>
            <span>Tap the <strong>Share</strong> button in Safari's bottom toolbar.</span>
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-weight: 700; background: var(--theme-accent, #2563eb); color: #fff; width: 20px; height: 20px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 0.75rem;">2</span>
            <span>Scroll down and select <strong>"Add to Home Screen" ➕</strong>.</span>
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-weight: 700; background: var(--theme-accent, #2563eb); color: #fff; width: 20px; height: 20px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 0.75rem;">3</span>
            <span>Tap <strong>Add</strong> at top right.</span>
          </div>
        </div>
        <button class="btn btn-primary btn-block" onclick="document.getElementById('pwaIosModal').remove()">Got it</button>
      </div>
    `;
    document.body.appendChild(modal);
    if (window.lucide) lucide.createIcons();
  }
}

// Global Singleton
window.pwaManager = new PWAManager();

