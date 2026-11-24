(function () {
  const TOKEN_KEY = "abi_jwt_token";
  const USER_KEY = "abi_user_data";
  const API_BASE = (
    window.API_BASE ||
    (location.hostname.includes("vercel.app")
      ? "https://azerbaijan-banking-intelligence.onrender.com"
      : "")
  ).replace(/\/$/, "");

  function resolveApiUrl(url) {
    if (typeof url === "string" && url.startsWith("/api/")) {
      return API_BASE + url;
    }
    return url;
  }

  function getToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function getUser() {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) || "null");
    } catch {
      return null;
    }
  }

  function saveAuth(token, user) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  window.abiLogout = function () {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    location.reload();
  };

  const origFetch = window.fetch;
  window.fetch = function (url, options = {}) {
    const token = getToken();
    const fullUrl = resolveApiUrl(url);
    const isApi = typeof fullUrl === "string" && fullUrl.includes("/api/");
    if (isApi && token) {
      options.headers = Object.assign({}, options.headers || {}, {
        Authorization: `Bearer ${token}`,
      });
    }
    return origFetch.call(this, fullUrl, options).then((res) => {
      if (res.status === 401 && !String(fullUrl).includes("/api/auth/")) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        renderAuthModal();
      }
      return res;
    });
  };

  function avatarMarkup(user, size = 28) {
    if (user && user.avatar_url) {
      return `<img src="${user.avatar_url}" alt="Avatar" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;border:1.5px solid #34d399;" />`;
    }
    const initial = ((user && user.full_name) || "U").charAt(0).toUpperCase();
    return `<span style="width:${size}px;height:${size}px;border-radius:50%;background:#10b981;color:#04150f;font-weight:700;font-size:${Math.round(size * 0.48)}px;display:inline-flex;align-items:center;justify-content:center;">${initial}</span>`;
  }

  function applyUserUI(user) {
    if (!user) return;

    const roleSwitch = document.getElementById("roleSwitch");
    if (roleSwitch) roleSwitch.style.display = "none";

    const targetBtn = document.querySelector(`#roleSwitch .seg-btn[data-role="${user.role}"]`);
    if (targetBtn) targetBtn.click();
    if (typeof window.setRole === "function") window.setRole(user.role);

    const greetingEl = document.getElementById("userGreeting");
    const roleLabelEl = document.getElementById("currentRoleLabel");
    const sidebarAvatar = document.querySelector(".sidebar-footer .avatar");
    const userCard = document.querySelector(".sidebar-footer .user-card");

    if (greetingEl) greetingEl.textContent = `Salam, ${user.full_name}!`;
    if (roleLabelEl) {
      roleLabelEl.textContent =
        user.department || (user.role === "worker" ? "Risk Analyst (Worker)" : "Müştəri (Customer)");
    }
    if (sidebarAvatar) {
      if (user.avatar_url) {
        sidebarAvatar.innerHTML = `<img src="${user.avatar_url}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;" />`;
        sidebarAvatar.style.padding = "0";
      } else {
        sidebarAvatar.textContent = (user.full_name || "U").charAt(0).toUpperCase();
      }
    }
    if (userCard) {
      userCard.style.cursor = "pointer";
      userCard.title = "Profili redaktə et";
      userCard.onclick = () => openProfileModal(getUser());
    }

    const topControls = document.querySelector(".topbar-controls");
    const oldBar = document.getElementById("abiUserHeader");
    if (oldBar) oldBar.remove();

    const bar = document.createElement("div");
    bar.id = "abiUserHeader";
    bar.style.cssText =
      "display:flex;align-items:center;gap:8px;background:#0b241c;border:1px solid #164e3b;padding:5px 10px;border-radius:999px;color:#ecfdf5;font-size:12px;";

    bar.innerHTML = `
      <div id="abiOpenProfile" style="display:flex;align-items:center;gap:7px;cursor:pointer;">
        ${avatarMarkup(user, 24)}
        <span><b>${user.full_name}</b></span>
      </div>
      <button type="button" id="abiProfileBtn" style="background:#064e3b;color:#a7f3d0;border:1px solid #10b98144;border-radius:999px;padding:3px 9px;cursor:pointer;font-size:11px;">Profil</button>
      <button type="button" onclick="abiLogout()" style="background:#7f1d1d;color:#fecaca;border:none;border-radius:999px;padding:3px 9px;cursor:pointer;font-size:11px;">Çıxış</button>
    `;

    if (topControls) {
      topControls.prepend(bar);
    } else {
      bar.style.position = "fixed";
      bar.style.top = "14px";
      bar.style.right = "18px";
      bar.style.zIndex = "999";
      document.body.appendChild(bar);
    }

    document.getElementById("abiOpenProfile").onclick = () => openProfileModal(getUser());
    document.getElementById("abiProfileBtn").onclick = () => openProfileModal(getUser());
  }

  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          const maxDim = 256;
          let w = img.width;
          let h = img.height;
          if (w > h) {
            if (w > maxDim) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            }
          } else {
            if (h > maxDim) {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Şəkil emal olunmadı"))), "image/jpeg", 0.85);
        };
        img.onerror = () => reject(new Error("Şəkil oxunmadı"));
        img.src = e.target.result;
      };
      reader.onerror = () => reject(new Error("Fayl oxunmadı"));
      reader.readAsDataURL(file);
    });
  }

  function openProfileModal(user) {
    if (!user || document.getElementById("abiProfileModal")) return;

    const modal = document.createElement("div");
    modal.id = "abiProfileModal";
    modal.style.cssText =
      "position:fixed;inset:0;z-index:9999;background:rgba(3,15,11,0.88);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px;";

    modal.innerHTML = `
      <div style="width:100%;max-width:440px;background:#081c15;border:1px solid #14532d;border-radius:16px;padding:24px;color:#ecfdf5;box-shadow:0 20px 50px rgba(0,0,0,0.65);position:relative;">
        <button type="button" id="closeProfileBtn" style="position:absolute;top:16px;right:16px;background:transparent;border:none;color:#94a3b8;font-size:20px;cursor:pointer;">×</button>
        <h3 style="margin:0 0 16px;color:#34d399;font-size:18px;">İstifadəçi Profili</h3>

        <div style="display:flex;align-items:center;gap:16px;margin-bottom:20px;padding:12px;background:#04120d;border:1px solid #1e3a2f;border-radius:12px;">
          <div id="profileAvatarPreview">${avatarMarkup(user, 64)}</div>
          <div style="flex:1;">
            <div style="font-weight:600;font-size:15px;">${user.full_name}</div>
            <div style="font-size:12px;color:#94a3b8;margin-bottom:8px;">${user.email} • ${user.role === "worker" ? "Bank Analitiki" : "Müştəri"}</div>
            <label style="display:inline-block;background:#10b981;color:#04150f;font-weight:600;font-size:12px;padding:5px 12px;border-radius:6px;cursor:pointer;">
              Şəkil seç
              <input id="avatarFileInput" type="file" accept="image/png,image/jpeg,image/webp" style="display:none;" />
            </label>
          </div>
        </div>

        <div id="profileMsg" style="display:none;padding:8px 12px;border-radius:8px;font-size:13px;margin-bottom:12px;"></div>

        <form id="profileForm" style="display:flex;flex-direction:column;gap:11px;">
          <div>
            <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Ad və Soyad</label>
            <input id="profName" type="text" required value="${user.full_name || ""}" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #1e3a2f;background:#04120d;color:#fff;" />
          </div>
          <div>
            <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Şöbə / Vəzifə (İstəyə bağlı)</label>
            <input id="profDept" type="text" placeholder="Məs: Kredit Riskləri Departamenti" value="${user.department || ""}" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #1e3a2f;background:#04120d;color:#fff;" />
          </div>
          <hr style="border:none;border-top:1px solid #1e3a2f;margin:4px 0;" />
          <div style="font-size:12px;color:#6ee7b7;">Parolu dəyişmək üçün (boş buraxa bilərsiniz):</div>
          <input id="profCurrPass" type="password" placeholder="Cari parol" style="padding:9px 10px;border-radius:8px;border:1px solid #1e3a2f;background:#04120d;color:#fff;" />
          <input id="profNewPass" type="password" minlength="8" placeholder="Yeni parol (minimum 8 simvol)" style="padding:9px 10px;border-radius:8px;border:1px solid #1e3a2f;background:#04120d;color:#fff;" />

          <button type="submit" id="profSaveBtn" style="margin-top:6px;padding:10px;border-radius:8px;border:none;background:#10b981;color:#04150f;font-weight:700;cursor:pointer;">Dəyişiklikləri yadda saxla</button>
        </form>
      </div>
    `;

    document.body.appendChild(modal);

    const msgBox = document.getElementById("profileMsg");
    function showMsg(text, isError = false) {
      msgBox.textContent = text;
      msgBox.style.display = "block";
      msgBox.style.background = isError ? "#450a0a" : "#064e3b";
      msgBox.style.border = isError ? "1px solid #991b1b" : "1px solid #10b981";
      msgBox.style.color = isError ? "#fecaca" : "#a7f3d0";
    }

    document.getElementById("closeProfileBtn").onclick = () => modal.remove();
    modal.onclick = (e) => {
      if (e.target === modal) modal.remove();
    };

    document.getElementById("avatarFileInput").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        showMsg("Şəkil yüklənir...");
        const compressed = await compressImage(file);
        const formData = new FormData();
        formData.append("file", compressed, "avatar.jpg");

        const res = await window.fetch("/api/auth/avatar", {
          method: "POST",
          body: formData,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Şəkil yüklənmədi");

        saveAuth(null, data.user);
        document.getElementById("profileAvatarPreview").innerHTML = avatarMarkup(data.user, 64);
        applyUserUI(data.user);
        showMsg("Profil şəkli yeniləndi!");
      } catch (err) {
        showMsg(err.message, true);
      }
    };

    document.getElementById("profileForm").onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById("profSaveBtn");
      btn.disabled = true;
      try {
        const body = {
          full_name: document.getElementById("profName").value,
          department: document.getElementById("profDept").value,
        };
        const currPass = document.getElementById("profCurrPass").value;
        const newPass = document.getElementById("profNewPass").value;
        if (newPass) {
          body.current_password = currPass;
          body.new_password = newPass;
        }

        const res = await window.fetch("/api/auth/profile", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Yeniləmə zamanı xəta");

        saveAuth(data.token, data.user);
        applyUserUI(data.user);
        showMsg("Profil məlumatları yadda saxlanıldı!");
      } catch (err) {
        showMsg(err.message, true);
      } finally {
        btn.disabled = false;
      }
    };
  }

  function renderAuthModal() {
    if (document.getElementById("abiAuthOverlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "abiAuthOverlay";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:9999;background:rgba(3,15,11,0.92);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;";

    overlay.innerHTML = `
      <div style="width:100%;max-width:410px;background:#081c15;border:1px solid #14532d;border-radius:16px;padding:24px;color:#ecfdf5;box-shadow:0 20px 50px rgba(0,0,0,0.6);">
        <h2 style="margin:0 0 6px;font-size:20px;color:#34d399;">Azerbaijan Banking Intelligence</h2>
        <p style="margin:0 0 18px;font-size:13px;color:#94a3b8;">Davam etmək üçün daxil olun və ya hesab yaradın</p>

        <div style="display:flex;gap:8px;margin-bottom:16px;">
          <button type="button" id="tabLogin" style="flex:1;padding:8px;border-radius:8px;border:none;background:#10b981;color:#04150f;font-weight:600;cursor:pointer;">Giriş</button>
          <button type="button" id="tabRegister" style="flex:1;padding:8px;border-radius:8px;border:1px solid #1e3a2f;background:transparent;color:#94a3b8;font-weight:600;cursor:pointer;">Qeydiyyat</button>
        </div>

        <div id="authError" style="display:none;background:#450a0a;border:1px solid #991b1b;color:#fecaca;padding:8px 12px;border-radius:8px;font-size:13px;margin-bottom:12px;"></div>

        <form id="authForm" style="display:flex;flex-direction:column;gap:12px;">
          <div id="regFields" style="display:none;flex-direction:column;gap:12px;">
            <input id="authName" type="text" placeholder="Ad və Soyad" style="padding:10px;border-radius:8px;border:1px solid #1e3a2f;background:#04120d;color:#fff;" />
            <select id="authRole" style="padding:10px;border-radius:8px;border:1px solid #1e3a2f;background:#04120d;color:#fff;">
              <option value="customer">Müştəri (Customer)</option>
              <option value="worker">Bank Analitiki (Worker)</option>
            </select>
            <input id="authInvite" type="text" placeholder="Analitik dəvət kodu (WORKER_INVITE_CODE)" style="display:none;padding:10px;border-radius:8px;border:1px solid #1e3a2f;background:#04120d;color:#fff;" />
          </div>

          <input id="authEmail" type="email" required placeholder="E-poçt ünvanı" style="padding:10px;border-radius:8px;border:1px solid #1e3a2f;background:#04120d;color:#fff;" />
          <input id="authPass" type="password" required minlength="8" placeholder="Parol (minimum 8 simvol)" style="padding:10px;border-radius:8px;border:1px solid #1e3a2f;background:#04120d;color:#fff;" />

          <button type="submit" id="authSubmitBtn" style="margin-top:4px;padding:11px;border-radius:8px;border:none;background:#10b981;color:#04150f;font-weight:700;cursor:pointer;">Daxil ol</button>
        </form>
      </div>
    `;

    document.body.appendChild(overlay);

    let isRegister = false;
    const tabLogin = document.getElementById("tabLogin");
    const tabRegister = document.getElementById("tabRegister");
    const regFields = document.getElementById("regFields");
    const authRole = document.getElementById("authRole");
    const authInvite = document.getElementById("authInvite");
    const submitBtn = document.getElementById("authSubmitBtn");
    const errBox = document.getElementById("authError");

    tabLogin.onclick = () => {
      isRegister = false;
      regFields.style.display = "none";
      submitBtn.textContent = "Daxil ol";
      tabLogin.style.background = "#10b981";
      tabLogin.style.color = "#04150f";
      tabRegister.style.background = "transparent";
      tabRegister.style.color = "#94a3b8";
      errBox.style.display = "none";
    };

    tabRegister.onclick = () => {
      isRegister = true;
      regFields.style.display = "flex";
      submitBtn.textContent = "Qeydiyyatdan keç";
      tabRegister.style.background = "#10b981";
      tabRegister.style.color = "#04150f";
      tabLogin.style.background = "transparent";
      tabLogin.style.color = "#94a3b8";
      errBox.style.display = "none";
    };

    authRole.onchange = () => {
      authInvite.style.display = authRole.value === "worker" ? "block" : "none";
    };

    document.getElementById("authForm").onsubmit = async (e) => {
      e.preventDefault();
      errBox.style.display = "none";
      submitBtn.disabled = true;

      const endpoint = resolveApiUrl(isRegister ? "/api/auth/register" : "/api/auth/login");
      const payload = isRegister
        ? {
            full_name: document.getElementById("authName").value,
            email: document.getElementById("authEmail").value,
            password: document.getElementById("authPass").value,
            role: authRole.value,
            invite_code: authInvite.value,
          }
        : {
            email: document.getElementById("authEmail").value,
            password: document.getElementById("authPass").value,
          };

      try {
        const res = await origFetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Xəta baş verdi.");

        saveAuth(data.token, data.user);
        overlay.remove();
        applyUserUI(data.user);
        location.reload();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.style.display = "block";
      } finally {
        submitBtn.disabled = false;
      }
    };
  }

  async function initAuth() {
    const token = getToken();
    const user = getUser();
    if (!token || !user) {
      renderAuthModal();
    } else {
      applyUserUI(user);
      try {
        const res = await window.fetch("/api/auth/me");
        if (res.ok) {
          const freshUser = await res.json();
          saveAuth(null, freshUser);
          applyUserUI(freshUser);
        }
      } catch {}
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAuth);
  } else {
    initAuth();
  }
})();