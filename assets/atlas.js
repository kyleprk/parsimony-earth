(() => {
    "use strict";
    const byId = id => document.getElementById(id);
    const svgNS = "http://www.w3.org/2000/svg";
    const indicator = byId("atlas-indicator");
    const countrySelect = byId("atlas-country");
    const mode = byId("atlas-mode");
    const svg = byId("atlas-map");
    const group = byId("atlas-countries");
    const loading = byId("atlas-loading");
    const colors = ["#edf5eb", "#cce3c8", "#9dca9a", "#67a871", "#377b49", "#184f31"];
    const measures = {
        electricity: { col:3, gap:true, title:"People without electricity access", code:"EG.ELC.ACCS.ZS", note:"Access does not measure reliability, affordability or electricity quality.", links:[["Energy","/landscape/energy/"]], pathway:"Clean electricity generation, storage and grid improvements may help meet electricity needs." },
        cooking: { col:4, gap:true, title:"People without clean cooking access", code:"EG.CFT.ACCS.ZS", note:"Measures primary reliance on clean cooking fuels and technologies.", links:[["Energy","/landscape/energy/"],["Atmosphere","/landscape/atmosphere/"]], pathway:"Clean energy access and reducing household air pollution are closely related." },
        water: { col:5, gap:true, title:"People without basic drinking water", code:"SH.H2O.BASW.ZS", note:"Basic water means use of an improved source within a 30-minute round trip; it is not the same as safely managed water.", links:[["Water","/landscape/water/"],["Energy","/landscape/energy/"]], pathway:"Water efficiency and clean energy for pumping and treatment are related solution areas." },
        sanitation: { col:6, gap:true, title:"People without basic sanitation", code:"SH.STA.BASS.ZS", note:"Basic sanitation means use of improved facilities not shared with other households.", links:[["Waste","/landscape/waste/"],["Water","/landscape/water/"]], pathway:"Wastewater treatment, methane management and water infrastructure are related solution areas." },
        food: { col:7, gap:false, title:"People experiencing undernourishment", code:"SN.ITK.DEFC.ZS", note:"FAO model-based dietary energy inadequacy; values at the 2.5% reporting floor are upper bounds and estimates use three-year moving averages.", links:[["Food","/landscape/food/"],["Water","/landscape/water/"]], pathway:"Climate-resilient farming, reduced food loss and water management may help, depending on local circumstances." }
    };
    let data = new Map(), countries = new Map(), paths = [], active = "electricity", measure = "rate", selected = "";
    const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"], {type:"region"}) : null;
    const displayName = (iso2, code) => ({CHI:"Channel Islands",XKX:"Kosovo"}[code] || (names && names.of(iso2)) || code);
    const num = value => value === "" ? null : Number(value);
    const formatCount = v => {
        if (v === null) return "No data";
        if (v === 0) return "0";
        if (v < 1) return "<1";
        return new Intl.NumberFormat("en", {notation:"compact",maximumSignificantDigits:3}).format(v);
    };
    const formatRate = v => v === null ? "No data" : v > 0 && v < .1 ? "<0.1%" : new Intl.NumberFormat("en",{maximumFractionDigits:1}).format(v) + "%";
    const calculate = (row, key=active) => {
        const s=measures[key], source=row && row.values[s.col-3];
        if (source === null || source === undefined) return {rate:null,count:null,bounded:false};
        const rate=s.gap ? Math.max(0,100-source) : source;
        return {rate,count:row.population*rate/100,bounded:key==="food" && source===2.5};
    };
    function formatValue(v, type) {
        const value=v[type];
        if(value===null) return "No data";
        return (v.bounded?"≤":"")+(type==="rate"?formatRate(value):formatCount(value));
    }
    // Equal Earth projection. The public-domain boundaries contain antimeridian-split rings.
    function project(coord) {
        const M=Math.sqrt(3)/2, A1=1.340264,A2=-.081106,A3=.000893,A4=.003796;
        const lambda=coord[0]*Math.PI/180, phi=coord[1]*Math.PI/180;
        const t=Math.asin(M*Math.sin(phi)), t2=t*t, t6=t2*t2*t2;
        const x=lambda*Math.cos(t)/(M*(A1+3*A2*t2+t6*(7*A3+9*A4*t2)));
        const y=t*(A1+A2*t2+t6*(A3+A4*t2));
        return [500+170*x,230-170*y];
    }
    function geometryPath(g) {
        if(g.type==="GeometryCollection")return g.geometries.map(geometryPath).join("");
        if(g.type!=="Polygon" && g.type!=="MultiPolygon")return "";
        const polygons=g.type==="Polygon"?[g.coordinates]:g.coordinates;
        return polygons.map(p=>p.map(ring=>ring.map((c,i)=>{
            const p=project(c);
            return (i?"L":"M")+p.map(v=>v.toFixed(2)).join(" ");
        }).join("")+"Z").join("")).join("");
    }
    function buildMap(geo) {
        for(const feature of geo.features){
            const p=feature.properties, name=p.name;
            let code=p["ISO3166-1-Alpha-3"];
            if(code==="ATA") continue;
            if(code==="-99")code=name==="Kosovo"?"XKX":"GEO_"+name.replace(/[^a-zA-Z]/g,"");
            if(!countries.has(code)) countries.set(code,name);
            const path=document.createElementNS(svgNS,"path");
            path.setAttribute("d",geometryPath(feature.geometry));
            path.setAttribute("fill-rule","evenodd");
            path.setAttribute("class","atlas-country");
            path.dataset.code=code;
            const title=document.createElementNS(svgNS,"title");
            path.appendChild(title);
            path.addEventListener("click",()=>{if(!dragged)selectCountry(code);});
            group.appendChild(path);
            paths.push({path,title,code});
        }
        const frag=document.createDocumentFragment();
        for(const [code,name] of [...countries.entries()].sort((a,b)=>a[1].localeCompare(b[1]))){
            const option=document.createElement("option");
            option.value=code;option.textContent=name;
            frag.append(option);
        }
        countrySelect.append(frag);
    }
    const palette = {
        rate: {breaks:[5,20,40,60,80], labels:["0–<5%","5–<20%","20–<40%","40–<60%","60–<80%","80–100%"]},
        count:{breaks:[100000,1000000,5000000,25000000,100000000],labels:["<100k","100k–<1m","1m–<5m","5m–<25m","25m–<100m","100m+"]}
    };
    function colorFor(val) {
        if(val===null)return "url(#atlas-nodata)";
        const idx=palette[measure].breaks.findIndex(b=>val<b);
        return colors[idx<0?5:idx];
    }
    function updateLegend(){
        const legend=byId("atlas-legend");
        legend.replaceChildren();
        for(const [i,label] of [...palette[measure].labels,"No data"].entries()){
            const el=document.createElement("span");el.className="atlas-legend-key";
            const swatch=document.createElementNS(svgNS,"svg");swatch.setAttribute("width","19");swatch.setAttribute("height","12");swatch.setAttribute("aria-hidden","true");
            const rect=document.createElementNS(svgNS,"rect");rect.setAttribute("width","19");rect.setAttribute("height","12");rect.setAttribute("fill",i<6?colors[i]:"#e5e7e4");swatch.append(rect);
            if(i===6){const line=document.createElementNS(svgNS,"path");line.setAttribute("d","M0 10L10 0M5 12L17 0M12 12L19 5");line.setAttribute("stroke","#9da59d");line.setAttribute("stroke-width",".8");swatch.append(line);}
            el.append(swatch,document.createTextNode(label));legend.append(el);
        }
    }
    function updateDetails(){
        const detail=byId("atlas-detail"), head=byId("atlas-detail-name"), spec=measures[active];
        detail.replaceChildren();
        if(!selected){head.textContent="Explore a country";const p=document.createElement("p");p.className="atlas-muted";p.textContent="Choose a country on the map or in the selector to see the share and estimated number of people affected.";detail.append(p);}
        else {
            head.textContent=countries.get(selected);
            const v=calculate(data.get(selected));
            const grid=document.createElement("div");grid.className="atlas-metrics";
            for(const [m,label] of [["rate","Share of population"],["count","Estimated people affected"]]){
                const el=document.createElement("div");el.className="atlas-metric";
                const strong=document.createElement("strong");strong.textContent=formatValue(v,m);
                const span=document.createElement("span");span.textContent=label;
                el.append(strong,span);grid.append(el);
            }
            const p=document.createElement("p");p.className="atlas-muted";p.textContent=v.rate===null?"No 2023 observation is available for this indicator.":spec.note;
            detail.append(grid,p);
            const src=document.createElement("a");src.className="u atlas-muted";src.href="https://data.worldbank.org/indicator/"+spec.code;src.textContent="Indicator source · 2023";detail.append(src);
        }
        byId("atlas-pathways-note").textContent=spec.pathway;
        const links=byId("atlas-pathways-links");links.replaceChildren();
        for(const [label,href] of spec.links){const a=document.createElement("a");a.className="u";a.href=href;a.textContent=label+" →";links.append(a);}
    }
    function updateRanking(){
        const list=byId("atlas-ranking-list");list.replaceChildren();
        const ordered=[...data.entries()].map(([code,row])=>({code,v:calculate(row)})).filter(x=>x.v[measure]!==null && !x.v.bounded).sort((a,b)=>b.v[measure]-a.v[measure]).slice(0,6);
        byId("atlas-ranking-caption").textContent=(measure==="rate"?"By share of population.":"By estimated people affected.")+(active==="food"?" Reporting-floor values excluded from ranking.":"");
        for(const {code,v} of ordered){
            const li=document.createElement("li"),b=document.createElement("button");b.type="button";b.className="atlas-rank-button";
            b.setAttribute("aria-pressed",String(code===selected));const val=document.createElement("strong");val.textContent=formatValue(v,measure);b.append(document.createTextNode(countries.get(code)),val);b.addEventListener("click",()=>selectCountry(code));li.append(b);list.append(li);
        }
    }
    function paint(){
        const spec=measures[active];
        byId("atlas-map-title").textContent=spec.title;
        byId("atlas-map-caption").textContent="2023 · "+(measure==="rate"?"Share of population":"Estimated people affected");
        const n=[...data.values()].filter(r=>calculate(r).rate!==null).length;
        byId("atlas-coverage").textContent=n+" of "+data.size+" countries/economies with data";
        byId("atlas-map-note").textContent="Select a country. Darker shading indicates greater need; hatching indicates missing data."+(active==="food"?" Values at 2.5% are upper bounds, including in the count view.":"");
        for(const {path,title,code} of paths){
            const v=calculate(data.get(code));path.setAttribute("fill",colorFor(v[measure]));
            path.classList.toggle("is-selected",code===selected);title.textContent=countries.get(code)+": "+formatValue(v,measure);
            if(code===selected) group.append(path);
        }
        updateLegend();updateDetails();updateRanking();
    }
    function selectCountry(code){selected=code;countrySelect.value=code;paint();}
    indicator.addEventListener("change",()=>{active=indicator.value;paint();});
    mode.addEventListener("change",e=>{if(e.target.name==="atlas-measure"){measure=e.target.value;paint();}});
    countrySelect.addEventListener("change",()=>selectCountry(countrySelect.value));
    const W=1000,H=445; let zoom=1, x=0,y=0, down=null, dragged=false;
    function setView(){
        const w=W/zoom,h=H/zoom;x=Math.max(0,Math.min(W-w,x));y=Math.max(0,Math.min(H-h,y));
        svg.setAttribute("viewBox",[x,y,w,h].join(" "));svg.classList.toggle("is-zoomed",zoom>1);
        byId("atlas-zoom-in").disabled=zoom>=8;byId("atlas-zoom-out").disabled=zoom<=1;byId("atlas-reset").disabled=zoom<=1;
    }
    function changeZoom(factor){
        const cx=x+W/zoom/2,cy=y+H/zoom/2;
        zoom=Math.max(1,Math.min(8,zoom*factor));x=cx-W/zoom/2;y=cy-H/zoom/2;setView();
    }
    byId("atlas-zoom-in").addEventListener("click",()=>changeZoom(1.5));
    byId("atlas-zoom-out").addEventListener("click",()=>changeZoom(1/1.5));
    byId("atlas-reset").addEventListener("click",()=>{zoom=1;x=y=0;setView();});
    svg.addEventListener("pointerdown",e=>{dragged=false;if(zoom>1 && e.button===0)down={id:e.pointerId,startX:e.clientX,startY:e.clientY,x,y};});
    svg.addEventListener("pointermove",e=>{
        if(!down||down.id!==e.pointerId)return;
        const dx=e.clientX-down.startX,dy=e.clientY-down.startY;
        if(!dragged&&Math.hypot(dx,dy)<4)return;
        if(!dragged){dragged=true;svg.setPointerCapture(e.pointerId);svg.classList.add("is-dragging");}
        const box=svg.getBoundingClientRect();x=down.x-dx*(W/zoom)/box.width;y=down.y-dy*(H/zoom)/box.height;setView();
    });
    const endDrag=()=>{down=null;svg.classList.remove("is-dragging");setTimeout(()=>{dragged=false;},0);};
    svg.addEventListener("pointerup",endDrag);svg.addEventListener("pointercancel",endDrag);svg.addEventListener("lostpointercapture",endDrag);
    function readCsv(csv) {
        const rows=csv.trimEnd().split(/\r?\n/).slice(1);
        for(const line of rows){const a=line.split(",");if(a.length!==8)throw Error("Unexpected data format");
            const [code,iso2,pop]=a;
            const population=Number(pop),values=a.slice(3).map(num);
            if(!population||values.some(v=>v!==null&&(!Number.isFinite(v)||v<0||v>100)))throw Error("Invalid source value");
            data.set(code,{population,values});countries.set(code,displayName(iso2,code));
        }
        if(data.size!==217)throw Error("Unexpected number of countries in snapshot");
    }
    async function load(){
        try {
            const [csv,geo]=await Promise.all([fetch("/atlas/indicators-2023.csv"),fetch("/atlas/boundaries.geojson")]);
            if(!csv.ok||!geo.ok)throw Error("Could not load map data");
            const [ct,gt]=await Promise.all([csv.text(),geo.json()]);
            readCsv(ct);buildMap(gt);paint();
            loading.hidden=true;indicator.disabled=false;countrySelect.disabled=false;mode.disabled=false;setView();
        } catch(e) {
            loading.textContent="The map could not load. Try refreshing, or download the data from Sources & methodology.";
            console.error("Atlas:", e.message);
        }
    }
    load();
})();