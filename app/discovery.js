(() => {
'use strict';

const terms = ['radio stations listen live', 'FM radio online live stream'];
const fold = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const radioWords = /radio|emisora|station|radiodif|radyo|радио|راديو|ラジオ|广播|廣播|라디오|\bfm\b/i;
const streamPath = /\.(mp3|aacp?|ogg|opus|m3u|pls)$|\/(stream|live|listen)(?:\/|$)/i;

function url(value, base) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
        const u = new URL(value, base);
        if (u.protocol === 'https:' && (!u.port || (+u.port>=8000 && +u.port<=8999)) && !u.username && !u.password && u.hostname.includes('.')) {
            u.hash = '';
            return u.href;
        }
    } catch {}
    return '';
}

function parsed(body, type) {
    // Parse inertly in a template so external images, frames and scripts never load.
    if (type === 'application/xml') return new DOMParser().parseFromString(body, 'application/xml');
    const template = document.createElement('template');
    template.innerHTML = body;
    return template.content;
}

function localName(text, city) {
    const clean = fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
    return [city.name, city.ascii].some(name => {
        const term = fold(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
        return term.length >= 2 && (' '+clean+' ').includes(' '+term+' ');
    });
}

function stationsOnPage(result, city, trustedStation) {
    const doc = parsed(result.body);
    const heading = doc.querySelector('h1')?.textContent || '';
    const title = doc.querySelector('title')?.textContent || '';
    const description = doc.querySelector('meta[name="description"]')?.content || '';
    const identity = title+' '+heading+' '+description;
    if (!trustedStation && (!localName(identity, city) || !radioWords.test(identity))) return null;

    const candidates = new Map();
    const isRadioBox = new URL(result.url).hostname === 'onlineradiobox.com';
    const cards = isRadioBox ? doc.querySelectorAll('.stations__station') : [];
    if (isRadioBox) {
        for (const card of cards) {
            const button = card.querySelector('button[stream][radioname]');
            const source = url(card.querySelector('figure a[href]')?.getAttribute('href'),result.url);
            if (!button || !source) continue;
            const stream = url(button.getAttribute('stream'),result.url);
            if (stream && !/\.m3u8(?:\?|$)/i.test(stream))
                candidates.set(stream,{name:button.getAttribute('radioname').slice(0,90),stream,source,
                    logo:url(button.getAttribute('radioimg'),result.url)});
            if (candidates.size>=8) break;
        }
        // City pages also contain a shared player with an unrelated station.
        if (cards.length) return {candidates:[...candidates.values()],children:[]};
    }
    function add(value, name, logo) {
        const stream = url(value, result.url);
        if (!stream || /\.(m3u8|wav|mp4|webm|pdf)$/i.test(new URL(stream).pathname)) return;
        name = (trustedStation?.name || name || heading || title || '').trim().slice(0, 90);
        if (name && !candidates.has(stream)) candidates.set(stream, {name, stream, source:result.url,logo:url(logo,result.url)});
    }
    for (const element of doc.querySelectorAll(isRadioBox?'button[stream][radioname]':'audio[src],audio source[src],[data-stream],[data-stream-url],a[href]')) {
        const data = element.getAttribute('data-stream-url') || element.getAttribute('data-stream');
        if (isRadioBox && element.closest('.stations__station')) continue;
        const link = data || element.getAttribute('stream') || element.getAttribute('src') || element.getAttribute('href');
        if (!link || (!data && element.tagName==='A' && !streamPath.test(link))) continue;
        add(link, element.getAttribute('radioname') || element.getAttribute('data-name') || element.getAttribute('title') ||
            (element.matches('a') ? element.textContent.replace(/^\s*(listen|play|live stream)\s*$/i,'') : ''),
            element.getAttribute('radioimg'));
        if (candidates.size >= 8) break;
    }
    const children = [];
    const origin = new URL(result.url).origin;
    if (!trustedStation) {
        for (const link of doc.querySelectorAll('a[href]')) {
            const href = url(link.getAttribute('href'),result.url);
            const text = link.textContent.trim();
            if (href && href!==result.url && new URL(href).origin===origin && text.length>=3 &&
                radioWords.test(text+' '+new URL(href).pathname) && !children.some(r=>r.href===href))
                children.push({href,name:text});
            if (children.length >= 5) break;
        }
    }
    return {candidates:[...candidates.values()], children};
}

async function discover(options) {
    const {latitude,longitude,radius,read,check,stopped,found,countryName,distance,places,
        known=()=>false,progress=()=>{},signal} = options;
    const position = {latitude,longitude};
    let city, nearest = Math.min(110,radius);
    for (const [name,ascii,y,x,country] of places) {
        const km = distance({x,y},position);
        if (km < nearest) {
            city = {name,ascii,y,x,country};
            nearest = km;
        }
    }
    if (!city) return {located:false};

    const tried = new Set();
    let checks = 0;
    const verified=new Map();
    let verification = Promise.resolve();
    function queueCheck(candidate){
        if(verified.has(candidate.stream))return verified.get(candidate.stream);
        const verify=verification.then(async ()=>{
            if(stopped())return null;
            progress(++checks);
            try{return await check(candidate.stream)}catch{return null}
        });
        verified.set(candidate.stream,verify);
        verification=verify.catch(()=>null);
        return verify;
    }
    async function probe(candidate, point=null, depth=0) {
        const key=(point?'pin:':'web:')+candidate.stream;
        if (stopped() || tried.size>=30 || !candidate.stream || tried.has(key) || known(candidate.stream,point)) return false;
        tried.add(key);
        if (/\.(m3u|pls)$/i.test(new URL(candidate.stream).pathname)) {
            if (depth) return false;
            const playlist = await read(candidate.stream,'page');
            if (!playlist || /#EXT-X-/i.test(playlist.body)) return false;
            for (const line of playlist.body.split(/\r?\n/).slice(0,35)) {
                const entry = line.trim().replace(/^File\d+=/i,'');
                if (!entry || entry.startsWith('#') || !/^(https:\/\/|\/)/i.test(entry)) continue;
                if (await probe({...candidate,stream:url(entry,playlist.url)},point,1)) return true;
            }
            return false;
        }
        const format=await queueCheck(candidate);
        if (!format || stopped()) return false;
        return found({
            name:candidate.name, city:point?.label||'', country:city.country, genre:'RADIO',
            codec:format==='DIRECT'?'':format,url:candidate.stream,origin:candidate.source,logo:candidate.logo||null,
            ...(point?{x:point.x,y:point.y,location:'catalog',locationSource:point.source}:
                {location:'unverified',discoveryArea:{name:city.name,x:city.x,y:city.y}}),
            custom:true
        });
    }

    async function fetchCountry() {
        for (const host of ['de1','nl1']) {
            if (stopped()) return [];
            try {
                const params = new URLSearchParams({countrycode:city.country,has_geo_info:'true',limit:'10000'});
                const response = await fetch('https://'+host+'.api.radio-browser.info/json/stations/search?'+params,
                    {credentials:'omit',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(8000)]):AbortSignal.timeout(8000)});
                if (response.ok) return await response.json();
            } catch {}
        }
        return [];
    }

    async function searchWeb() {
        const queries=terms.map(async words=>{
            const query=[city.name,countryName(city.country),words].join(' ');
            const reply=await read('https://www.bing.com/search?format=rss&q='+encodeURIComponent(query),'page');
            return reply?Array.from(parsed(reply.body,'application/xml').querySelectorAll('item')):[];
        });
        const results=new Set();
        for(const item of (await Promise.all(queries)).flat()){
            const title=item.querySelector('title')?.textContent||'';
            const snippet=item.querySelector('description')?.textContent||'';
            const source=url(item.querySelector('link')?.textContent?.trim());
            if(source&&radioWords.test(title+' '+snippet)&&localName(title+' '+snippet,city))results.add(source);
        }
        for(const source of [...results].slice(0,5))await visit(source);
    }

    const pages = new Set();
    async function visit(href, station, point=null) {
        if (!href || stopped() || pages.size>=14 || pages.has(href)) return;
        pages.add(href);
        const page = await read(href,'page');
        if (!page || stopped()) return;
        const result = stationsOnPage(page,city,station);
        if (!result) return;
        for (const item of result.candidates) await probe(item,point);
        if (!station && new URL(page.url).hostname !== 'onlineradiobox.com') {
            for (const child of result.children) {
                if (stopped() || pages.size>=14) break;
                if (pages.has(child.href)) continue;
                pages.add(child.href);
                const detail = await read(child.href,'page');
                if (!detail) continue;
                for (const item of stationsOnPage(detail,city,child)?.candidates || []) await probe(item);
            }
        }
    }

    async function searchCatalog(){
        const rows=await fetchCountry();
        const local=(Array.isArray(rows)?rows:[]).filter(row=>
            Number.isFinite(row.geo_lat)&&Number.isFinite(row.geo_long)&&
            distance({x:row.geo_long,y:row.geo_lat},position)<=radius&&
            distance({x:row.geo_long,y:row.geo_lat},{latitude:city.y,longitude:city.x})<=55
        ).sort((a,b)=>Number(b.lastcheckok)-Number(a.lastcheckok)).slice(0,12);
        for(const row of local){
            if(stopped())break;
            const name=String(row.name||'').trim().slice(0,90);
            if(!name)continue;
            const homepage=url(row.homepage);
            const stream=url(row.url)||url(row.url_resolved);
            const source=/^[0-9a-f-]{36}$/i.test(row.stationuuid||'')?
                'https://www.radio-browser.info/history/'+row.stationuuid:
                'https://www.radio-browser.info/search?page=1&name='+encodeURIComponent(name);
            const point={x:row.geo_long,y:row.geo_lat,label:String(row.state||'').trim(),source};
            const station={name,stream,source,logo:url(row.favicon)};
            if(stream&&known(stream,point))continue;
            if(!await probe(station,point)&&homepage)await visit(homepage,station);
        }
    }
    const aggregator='https://onlineradiobox.com/'+city.country.toLowerCase()+'/'+
        encodeURIComponent(city.name.toLowerCase()).replace(/%20/g,'-');
    await Promise.all([visit(aggregator),searchCatalog(),searchWeb()]);
    return {located:true};
}

async function canonicalZenoStream(station,stream) {
    if (!stream.hostname.endsWith('.surfernetwork.com') || !stream.searchParams.has('zt')) return null;
    try {
        const endpoint='https://de1.api.radio-browser.info/json/stations/bynameexact/'+encodeURIComponent(station.name);
        const response=await fetch(endpoint,{credentials:'omit',signal:AbortSignal.timeout(3500)});
        if (!response.ok) return null;
        for (const entry of await response.json()) {
            if (entry.lastcheckok!==1 || entry.countrycode!==station.country ||
                fold(entry.name).trim()!==fold(station.name).trim()) continue;
            const canonical=new URL(entry.url);
            if (canonical.origin==='https://stream.zeno.fm' && canonical.pathname===stream.pathname &&
                !canonical.username && !canonical.password && !canonical.search && !canonical.hash) return canonical.href;
        }
    } catch {}
    return null;
}

// Refresh the public player URL instead of replaying a saved session URL.
window.inPumpStationStream = async (station, read, force = false) => {
    const stream = new URL(station.url);
    const token = stream.searchParams.get('zt');
    const canonical=await canonicalZenoStream(station,stream);
    if (canonical) return canonical;
    let expired = false;
    if (token && stream.hostname.endsWith('.surfernetwork.com')) {
        try {
            const payload = token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
            const expiry = JSON.parse(atob(payload)).exp;
            expired = Number.isFinite(expiry) && expiry <= Date.now()/1000+30;
        } catch {}
    }
    if (!expired && !force) return station.url;

    const source = url(station.origin);
    if (!source || new URL(source).hostname !== 'onlineradiobox.com' ||
        !/^\/[a-z]{2}\/[a-z0-9-]+\/$/i.test(new URL(source).pathname)) return null;
    const page = await read(source,'page');
    if (!page?.body || !page.url || new URL(page.url).pathname !== new URL(source).pathname ||
        new URL(page.url).origin !== new URL(source).origin) return null;

    const buttons = parsed(page.body).querySelectorAll('button[stream][radioname]');
    for (const button of buttons) {
        if (button.closest('.stations__station') ||
            fold(button.getAttribute('radioname')).trim() !== fold(station.name).trim()) continue;
        const fresh = url(button.getAttribute('stream'),page.url);
        if (fresh && !new URL(fresh).searchParams.has('zt')) return fresh;
    }
    return null;
};

window.inPumpStationLogo = async (station,read) => {
    const source=url(station.origin);
    if(!source)return '';
    const location=new URL(source);
    if(location.hostname!=='onlineradiobox.com'||!/^\/[a-z]{2}\/[a-z0-9-]+\/$/i.test(location.pathname))return '';
    const page=await read(source,'page');
    if(!page?.body||!page.url||new URL(page.url).origin!==location.origin||
        new URL(page.url).pathname!==location.pathname)return '';
    for(const button of parsed(page.body).querySelectorAll('button[radioimg][radioname]')){
        if(fold(button.getAttribute('radioname')).trim()===fold(station.name).trim()){
            const logo=url(button.getAttribute('radioimg'),page.url);
            if(logo)return logo;
        }
    }
    return '';
};

window.discoverLocalRadio = discover;
})();
