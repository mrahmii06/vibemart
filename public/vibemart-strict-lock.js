(function(){
  const PASS = window.VIBEMART_ADMIN_PASSCODE || "Admin@786";
  function forceLock(){
    document.querySelectorAll("[data-admin-panel], #adminPanel, .admin-panel, main, #app").forEach(el => {
      if (window.location.pathname.includes("admin")) {
        el.dataset.vmLocked = "1";
        el.style.filter = "blur(10px)";
        el.style.pointerEvents = "none";
      }
    });
  }
  function unlockView(){
    document.querySelectorAll("[data-admin-panel], #adminPanel, .admin-panel, main, #app").forEach(el => {
      el.dataset.vmLocked = "0";
      el.style.filter = "";
      el.style.pointerEvents = "";
    });
    const box = document.getElementById("vmForceLockOverlay");
    if (box) box.remove();
  }
  function showLockScreen(){
    if (!window.location.pathname.includes("admin")) return;
    forceLock();
    if (document.getElementById("vmForceLockOverlay")) return;
    const ov = document.createElement("div");
    ov.id = "vmForceLockOverlay";
    ov.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.92);z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,sans-serif;";
    ov.innerHTML = `<div style="width:100%;max-width:360px;background:#fff;border-radius:12px;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,.4)"><h3 style="margin:0 0 6px;color:#111">Admin Lock</h3><p style="margin:0 0 12px;font-size:13px;color:#555">Har baar open karne par password zaroori hai.</p><form id="vmForceLockForm"><input id="vmForceLockInput" type="password" placeholder="Password enter karein" autocomplete="off" required style="width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:8px;box-sizing:border-box"/><div id="vmForceLockMsg" style="color:#dc2626;font-size:12px;min-height:16px;margin-bottom:8px"></div><button type="submit" style="width:100%;padding:10px;border:0;border-radius:8px;background:#f85606;color:#fff;font-weight:700;cursor:pointer">Unlock Admin</button></form></div>`;
    document.body.appendChild(ov);
    const inp = document.getElementById("vmForceLockInput");
    if (inp) setTimeout(()=>inp.focus(), 30);
    document.getElementById("vmForceLockForm").onsubmit = function(e){
      e.preventDefault();
      if (inp.value === PASS) unlockView();
      else document.getElementById("vmForceLockMsg").textContent = "Galat password.";
    };
  }
  window.addEventListener("DOMContentLoaded", showLockScreen);
  window.addEventListener("pageshow", showLockScreen);
  document.addEventListener("visibilitychange", () => { if (document.hidden && window.location.pathname.includes("admin")) showLockScreen(); });
})();
