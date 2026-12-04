/* PadhAI content-first notes reader. No AI/API calls are made here. */
(() => {
  const DB_NAME = "padhai-notes-cache-v1";
  const STORE = "chapter-content";
  const keyFor = (exam, subject, chapter, context = {}) => [exam, context.board, context.classLevel, context.stream, subject, chapter].map(x => String(x || "").trim().toLowerCase()).join("::");
  const rotational = {
    title: "Rotational Motion",
    subtitle: "JEE Main Physics • Complete chapter notes",
    overview: "Rotational motion describes the motion of an extended body about an axis. Every particle of a rigid body shares the same angular displacement, angular velocity and angular acceleration, while its linear speed depends on its distance from the axis.",
    sections: [
      { heading: "1. Angular variables and rotational kinematics", body: "Angular displacement is the angle swept by the radius vector. For an arc of length s on a circle of radius r, θ = s/r (in radians). Angular velocity is ω = dθ/dt and angular acceleration is α = dω/dt. For constant α: ω = ω₀ + αt; θ = ω₀t + ½αt²; ω² = ω₀² + 2αθ. These equations are valid only when angular acceleration is constant.", formula: "ω = ω₀ + αt  |  θ = ω₀t + ½αt²  |  ω² = ω₀² + 2αθ", trap: "Do not use constant-α equations when α varies with time or angle. Convert rpm to rad s⁻¹ before substitution: 1 rpm = 2π/60 rad s⁻¹.", example: "A wheel starts from rest with α = 2 rad s⁻² for 5 s. Then ω = 0 + 2×5 = 10 rad s⁻¹ and θ = ½×2×25 = 25 rad." },
      { heading: "2. Connection between linear and angular quantities", body: "For a point at perpendicular distance r from a fixed axis, s = rθ, v = rω and tangential acceleration aₜ = rα. The radial (centripetal) acceleration is aᵣ = rω² = v²/r and points towards the axis. Tangential acceleration changes the magnitude of velocity; radial acceleration changes its direction.", formula: "v = rω  |  aₜ = rα  |  aᵣ = rω² = v²/r", trap: "All points of a rigid body have the same ω, but points at different radii have different linear speeds. The total acceleration magnitude is √(aₜ² + aᵣ²)." },
      { heading: "3. Moment of inertia and radius of gyration", body: "Moment of inertia measures resistance to angular acceleration about a chosen axis. For particles I = Σmᵢrᵢ²; for a continuous body I = ∫r²dm. The perpendicular distance from the axis matters, so changing the axis changes I. Radius of gyration k is defined by I = Mk².", formula: "I = Σmᵢrᵢ² = ∫r²dm  |  I = Mk²", table: [["Body and axis","Moment of inertia"],["Thin ring, central normal axis","MR²"],["Disc/solid cylinder, symmetry axis","½MR²"],["Rod, centre and perpendicular","ML²/12"],["Rod, end and perpendicular","ML²/3"],["Solid sphere, diameter","2MR²/5"],["Thin spherical shell, diameter","2MR²/3"]], trap: "Never quote an M.I. value without naming its axis. For the same M and R, a ring has greater M.I. than a disc about their central normal axes." },
      { heading: "4. Axis theorems", body: "Parallel-axis theorem: the M.I. about an axis parallel to a centre-of-mass axis is I = ICM + Md², where d is the separation. Perpendicular-axis theorem: for a plane lamina, the M.I. about an axis perpendicular to its plane equals the sum about two mutually perpendicular in-plane axes through the same point.", formula: "I = ICM + Md²  |  Iz = Ix + Iy (plane lamina only)", trap: "The perpendicular-axis theorem is not a general theorem for three-dimensional bodies such as a solid sphere." },
      { heading: "5. Torque and rotational dynamics", body: "Torque is the turning effect of a force: τ = r×F and |τ| = rF sinφ, where φ is the angle between r and F. The lever arm is the perpendicular distance from the axis to the force's line of action. For a rigid body about a fixed axis, net torque is τnet = Iα. Rotational work is W = ∫τdθ; for constant torque W = τθ. Power is P = τω.", formula: "τ = rF sinφ  |  τnet = Iα  |  W = ∫τdθ  |  P = τω", trap: "A force whose line of action passes through the axis produces zero torque about that axis. For a massive pulley, tensions on the two sides are generally unequal." },
      { heading: "6. Angular momentum and conservation", body: "For a particle, L = r×p. For a rigid body rotating about a fixed principal axis, L = Iω. External torque satisfies τext = dL/dt. If net external torque about a chosen axis is zero, angular momentum about that axis is conserved: I₁ω₁ = I₂ω₂. Kinetic energy need not be conserved during the same process.", formula: "L = r×p  |  L = Iω  |  τext = dL/dt  |  I₁ω₁ = I₂ω₂", example: "If a rotating student pulls the arms inward and the moment of inertia changes from 4 to 2 kg m², an initial ω of 3 rad s⁻¹ becomes ωf = (4×3)/2 = 6 rad s⁻¹, provided external torque is negligible." },
      { heading: "7. Rolling motion", body: "Rolling combines translation of the centre of mass and rotation about it. For pure rolling without slipping, vCM = Rω and aCM = Rα. Total kinetic energy is the sum of translational and rotational parts: K = ½Mv² + ½ICMω². For a body rolling down an incline of angle θ, a = g sinθ/[1 + ICM/(MR²)].", formula: "vCM = Rω  |  K = ½Mv² + ½ICMω²  |  a = g sinθ/[1 + ICM/(MR²)]", table: [["Body","I/(MR²)"],["Ring","1"],["Disc / solid cylinder","1/2"],["Hollow sphere","2/3"],["Solid sphere","2/5"]], trap: "The condition v = Rω applies to pure rolling, not slipping. Rolling kinetic energy includes both translation and rotation." }
    ],
    graphs: [
      { title: "θ–t graph", detail: "Slope at any point gives angular velocity ω. A straight line means constant ω; a curved line means ω changes with time." },
      { title: "ω–t graph", detail: "Slope gives angular acceleration α. Signed area under the graph gives angular displacement Δθ." },
      { title: "τ–α graph", detail: "For fixed I and a fixed axis, τ = Iα is a straight line through the origin; its slope is I." }
    ],
    revision: ["Use radians in rotational equations.", "Same angular speed does not mean same linear speed.", "State the axis whenever using a moment-of-inertia formula.", "Apply conservation of angular momentum only when external torque about the chosen axis is zero.", "For pure rolling, combine v = Rω with energy or force equations."]
  };
  function openDB() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("IndexedDB unavailable"));
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "key" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function cacheRead(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      request.onsuccess = () => resolve(request.result?.content || null);
      request.onerror = () => reject(request.error);
    });
  }
  async function cacheWrite(key, content) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const request = db.transaction(STORE, "readwrite").objectStore(STORE).put({ key, content, savedAt: Date.now(), source: "bundled-pilot-content" });
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function sectionHTML(s) {
    let out = '<section class="pnotes-section"><h2>' + esc(s.heading) + '</h2><p>' + esc(s.body) + '</p>';
    if (s.formula) out += '<div class="pnotes-formula"><small>KEY RELATION</small><div>' + esc(s.formula) + '</div></div>';
    if (s.table) out += '<div class="pnotes-table-wrap"><table><tbody>' + s.table.map((r,i)=>'<tr>'+r.map(c=>'<'+(i===0?'th':'td')+'>'+esc(c)+'</'+(i===0?'th':'td')+'>').join('')+'</tr>').join('') + '</tbody></table></div>';
    if (s.example) out += '<aside class="pnotes-example"><b>WORKED EXAMPLE</b><p>' + esc(s.example) + '</p></aside>';
    if (s.trap) out += '<aside class="pnotes-trap"><b>COMMON TRAP</b><p>' + esc(s.trap) + '</p></aside>';
    return out + '</section>';
  }
  function graphHTML(g) {
    const points = Array.isArray(g.points) ? g.points : [];
    if (points.length < 2) return '<article class="pnotes-graph"><h3>' + esc(g.title) + '</h3><p>' + esc(g.description || "") + '</p></article>';
    const xs = points.map(p => Number(p.x)), ys = points.map(p => Number(p.y));
    if (![...xs, ...ys].every(Number.isFinite)) return "";
    let minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    if (minX === maxX) maxX = minX + 1;
    if (minY === maxY) maxY = minY + 1;
    const x = v => 54 + ((v - minX) / (maxX - minX)) * 420;
    const y = v => 132 - ((v - minY) / (maxY - minY)) * 100;
    const path = points.map((p, i) => (i ? "L" : "M") + x(Number(p.x)).toFixed(2) + " " + y(Number(p.y)).toFixed(2)).join(" ");
    return '<article class="pnotes-graph"><h3>' + esc(g.title) + '</h3><svg viewBox="0 0 520 176" role="img" aria-label="' + esc(g.title) + '">' +
      '<path d="M54 20V132H480" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
      '<path d="' + path + '" fill="none" stroke="#0891b2" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>' +
      points.map(p => '<circle cx="' + x(Number(p.x)).toFixed(2) + '" cy="' + y(Number(p.y)).toFixed(2) + '" r="3.5" fill="#0891b2"/>').join("") +
      '<text x="265" y="164" text-anchor="middle" fill="currentColor" font-size="11">' + esc(g.xAxisLabel) + '</text>' +
      '<text x="12" y="16" fill="currentColor" font-size="11">' + esc(g.yAxisLabel) + '</text></svg><p>' + esc(g.description || "") + '</p></article>';
  }
  function mountStyles() {
    if (document.getElementById("padhai-notes-styles")) return;
    const style = document.createElement("style"); style.id = "padhai-notes-styles";
    style.textContent = '.pnotes{max-width:920px;margin:0 auto;color:var(--fg);padding-bottom:32px}.pnotes-top{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:20px}.pnotes-actions{display:flex;gap:8px}.pnotes-btn{border:1px solid var(--line);background:var(--surface2);color:var(--fg);border-radius:10px;padding:9px 12px;font-weight:650}.pnotes-hero{padding:22px;border:1px solid var(--line);border-radius:18px;background:linear-gradient(135deg,var(--surface2),var(--surface));margin-bottom:16px}.pnotes-hero h1{font-size:clamp(25px,5vw,38px);margin:5px 0 8px}.pnotes-kicker{font-size:11px;letter-spacing:.14em;color:var(--cyan);font-weight:800}.pnotes-section{padding:20px 0;border-bottom:1px solid var(--line)}.pnotes-section h2{font-size:20px;margin:0 0 10px}.pnotes-section p{line-height:1.75;color:var(--fg);white-space:pre-wrap}.pnotes-formula{border-left:3px solid var(--cyan);background:var(--surface2);border-radius:8px;padding:13px 15px;margin:14px 0;font-size:17px;font-weight:750;overflow-wrap:anywhere}.pnotes-formula small{display:block;font-size:10px;letter-spacing:.12em;color:var(--muted);margin-bottom:7px}.pnotes-table-wrap{overflow-x:auto;margin:14px 0}.pnotes table{border-collapse:collapse;width:100%;font-size:14px}.pnotes th,.pnotes td{border:1px solid var(--line);padding:10px;text-align:left}.pnotes th{background:var(--surface2)}.pnotes-example,.pnotes-trap{padding:13px 15px;border-radius:10px;margin:13px 0;background:var(--surface2)}.pnotes-example{border-left:3px solid var(--good)}.pnotes-trap{border-left:3px solid var(--bad)}.pnotes-example p,.pnotes-trap p{margin:7px 0 0}.pnotes-graph{padding:15px;border:1px solid var(--line);border-radius:12px;margin:12px 0;background:var(--surface)}.pnotes-graph h3,.pnotes-diagram h3{margin:0 0 8px;font-size:16px}.pnotes-diagram{padding:16px;border:1px solid var(--line);border-radius:12px;margin:12px 0;background:var(--surface)}.pnotes-diagram-flow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:12px}.pnotes-diagram-flow span{padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--surface2);font-weight:650}.pnotes-diagram-flow i{color:var(--muted);font-style:normal}.pnotes-revision h2{margin-top:0}.pnotes-revision{background:var(--surface2);padding:16px;border-radius:12px;margin-top:18px}.pnotes-revision li{margin:8px 0;line-height:1.5}@media print{body{background:#fff!important;color:#111!important}.pnotes{color:#111!important;max-width:none}.pnotes-actions,.pnotes-back{display:none!important}.pnotes-section,.pnotes-hero,.pnotes-example,.pnotes-trap,.pnotes-formula{break-inside:avoid;border-color:#bbb!important;color:#111!important;background:#fff!important}.pnotes-section p{color:#111!important}.pnotes h1,.pnotes h2{color:#123!important}}';
    document.head.appendChild(style);
  }
  function graph(title, slope, area) {
    return '<div class="pnotes-graph"><b>'+esc(title)+'</b><svg viewBox="0 0 520 180" role="img" aria-label="'+esc(title)+' illustrative graph"><path d="M48 12V145H500" fill="none" stroke="currentColor" stroke-width="2"/><path d="M48 145 L465 35" fill="none" stroke="#06b6d4" stroke-width="3"/><text x="8" y="18" fill="currentColor" font-size="12">y</text><text x="490" y="166" fill="currentColor" font-size="12">t</text><text x="255" y="172" fill="currentColor" font-size="10">time</text></svg><p>'+esc(slope)+' '+esc(area)+'</p></div>';
  }
  async function open(chapter, subject, exam, main, onBack, context = {}) {
    mountStyles();
    const isPilot = /rotational motion/i.test(chapter) && /physics/i.test(subject);
    main.replaceChildren();
    const wrap = document.createElement("article"); wrap.className = "pnotes";
    const top = document.createElement("div"); top.className = "pnotes-top";
    const back = document.createElement("button"); back.className = "pnotes-btn pnotes-back"; back.textContent = "← Back to chapter"; back.onclick = onBack;
    const actions = document.createElement("div"); actions.className = "pnotes-actions";
    const print = document.createElement("button"); print.className = "pnotes-btn"; print.textContent = "Print / Save PDF"; print.onclick = () => window.print();
    actions.append(print); top.append(back, actions); wrap.append(top);
    const key = keyFor(exam, subject, chapter, context);
    let content = null, cacheStatus = "Bundled pilot content";
    // Prefer the latest owner-published shared chapter; fall back to this device's cache.
    try {
      const params = new URLSearchParams({
        exam, subject, chapter, language: context.language || "english",
        ...(context.board ? { board: context.board } : {}),
        ...(context.classLevel ? { classLevel: context.classLevel } : {}),
        ...(context.stream ? { stream: context.stream } : {}),
      });
      const response = await fetch("/api/public/chapter-notes?" + params.toString(), { headers: { Accept: "application/json" } });
      if (response.ok) {
        const result = await response.json();
        if (result.ok && result.found && result.note?.content) {
          const saved = result.note.content;
          content = {
            title: saved.title || chapter,
            subtitle: saved.subtitle || subject + " • " + exam,
            overview: saved.overview || "",
            learningObjectives: saved.learningObjectives || [],
            sections: (saved.sections || []).map(section => ({
              heading: section.heading,
              body: section.explanation,
              ...(section.keyPoints?.length ? { trap: "Key points: " + section.keyPoints.join(" • ") } : {})
            })),
            formulas: saved.formulas || [],
            diagrams: saved.diagrams || [],
            examples: saved.examples || [],
            examTricks: saved.examTricks || [],
            commonMistakes: saved.commonMistakes || [],
            graphs: saved.graphs || [],
            revision: saved.quickRevision || [],
          };
          cacheStatus = "Loaded approved shared notes (v" + result.note.version + ")";
          try { await cacheWrite(key, content); } catch {}
        }
      }
    } catch {}
    if (!content) {
      try { content = await cacheRead(key); } catch {}
      if (content) cacheStatus = "Loaded from this device cache";
    }
    if (!content && /rotational motion/i.test(chapter) && /physics/i.test(subject)) {
      content = rotational;
      try { await cacheWrite(key, content); cacheStatus = "Saved local pilot · awaiting shared publication"; } catch { cacheStatus = "Local pilot · offline cache unavailable"; }
    }
    if (!content) {
      const hero = document.createElement("header"); hero.className = "pnotes-hero";
      hero.innerHTML = '<div class="pnotes-kicker">PADHAI • CONTENT-FIRST NOTES</div><h1>'+esc(chapter)+'</h1><p>No approved shared notes or saved local copy is available yet. No AI generation was requested.</p>';
      wrap.append(hero); main.append(wrap); return;
    }
    const hero = document.createElement("header"); hero.className = "pnotes-hero";
    hero.innerHTML = '<div class="pnotes-kicker">PADHAI • '+esc(subject.toUpperCase())+' • '+esc(exam.toUpperCase())+'</div><h1>'+esc(content.title)+'</h1><p>'+esc(content.subtitle)+'</p><p>'+esc(content.overview)+'</p><small>'+esc(cacheStatus)+' · Shared database checked; no AI generation</small>';
    wrap.append(hero);
    const toc = document.createElement("nav"); toc.className = "pnotes-revision"; toc.innerHTML = '<b>IN THIS CHAPTER</b><ol>'+content.sections.map((s,i)=>'<li><a href="#pnotes-'+i+'" style="color:var(--cyan)">'+esc(s.heading)+'</a></li>').join("")+'</ol>';
    wrap.append(toc);
    content.sections.forEach((s,i)=>{const holder=document.createElement("div");holder.id="pnotes-"+i;holder.innerHTML=sectionHTML(s);wrap.append(holder);});
    if (content.learningObjectives?.length) {
      const objectives = document.createElement("section");
      objectives.className = "pnotes-revision";
      objectives.innerHTML = '<h2>Learning objectives</h2><ul>' + content.learningObjectives.map(x => '<li>' + esc(x) + '</li>').join("") + '</ul>';
      wrap.append(objectives);
    }
    if (content.diagrams?.length) {
      const diagrams = document.createElement("section");
      diagrams.className = "pnotes-section";
      diagrams.innerHTML = '<h2>Concept diagrams & visual maps</h2>' + content.diagrams.map(d =>
        '<article class="pnotes-diagram"><h3>' + esc(d.title) + '</h3><p>' + esc(d.description) + '</p>' +
        (d.labels?.length ? '<div class="pnotes-diagram-flow">' + d.labels.map((label, i) => '<span>' + esc(label) + '</span>' + (i < d.labels.length - 1 ? '<i aria-hidden="true">→</i>' : '')).join("") + '</div>' : '') +
        '</article>'
      ).join("");
      wrap.append(diagrams);
    }
    if (content.graphs?.length) {
      const graphWrap = document.createElement("section");
      graphWrap.className = "pnotes-section";
      graphWrap.innerHTML = '<h2>Graph interpretation</h2>' + content.graphs.map(graphHTML).join("");
      wrap.append(graphWrap);
    }
    const revision = document.createElement("section"); revision.className = "pnotes-revision"; revision.innerHTML = '<h2>Final revision checklist</h2><ul>'+content.revision.map(x=>'<li>'+esc(x)+'</li>').join("")+'</ul>'; wrap.append(revision);
    main.append(wrap);
  }
  window.PadhAINotes = { open };
})();
