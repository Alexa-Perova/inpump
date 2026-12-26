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
    if (isRadioBox) {
        const cards = doc.querySelectorAll('.stations__station');
        for (const card of cards) {
            const button = card.querySelector('button[stream][radioname]');
            const source = url(card.querySelector('figure a[href]')?.getAttribute('href'),result.url);
            if (!button || !source) continue;
            const stream = url(button.getAttribute('stream'),result.url);
            if (stream && !/\.m3u8(?:\?|$)/i.test(stream))
                candidates.set(stream,{name:button.getAttribute('radioname').slice(0,90),stream,source});
            if (candidates.size>=8) break;
        }
    }
    function add(value, name) {
        const stream = url(value, result.url);
        if (!stream || /\.(m3u8|wav|mp4|webm|pdf)$/i.test(new URL(stream).pathname)) return;
        name = (trustedStation?.name || name || heading || title || '').trim().slice(0, 90);
        if (name && !candidates.has(stream)) candidates.set(stream, {name, stream, source:result.url});
    }
    for (const element of doc.querySelectorAll(isRadioBox?'button[stream][radioname]':'audio[src],audio source[src],[data-stream],[data-stream-url],a[href]')) {
        const data = element.getAttribute('data-stream-url') || element.getAttribute('data-stream');
        if (isRadioBox && element.closest('.stations__station')) continue;
        const link = data || element.getAttribute('stream') || element.getAttribute('src') || element.getAttribute('href');
        if (!link || (!data && element.tagName==='A' && !streamPath.test(link))) continue;
        add(link, element.getAttribute('radioname') || element.getAttribute('data-name') || element.getAttribute('title') ||
            (element.matches('a') ? element.textContent.replace(/^\s*(listen|play|live stream)\s*$/i,'') : ''));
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
    const {latitude,longitude,radius,read,check,stopped,found,countryName,distance,places} = options;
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
    async function probe(candidate, point=city, depth=0) {
        if (stopped() || checks>=24 || !candidate.stream || tried.has(candidate.stream)) return false;
        tried.add(candidate.stream);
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
        checks++;
        const sample = await read(candidate.stream,'audio');
        if (!sample || stopped() || !await check(sample) || stopped()) return false;
        return found({
            name:candidate.name, city:city.name, country:city.country, genre:'RADIO', codec:'',
            x:point.x, y:point.y, url:sample.url, origin:candidate.source,
            approximate:point===city, custom:true
        });
    }

    async function fetchCountry() {
        for (const host of ['de1','nl1']) {
            if (stopped()) return [];
            try {
                const params = new URLSearchParams({countrycode:city.country,has_geo_info:'true',limit:'10000'});
                const response = await fetch('https://'+host+'.api.radio-browser.info/json/stations/search?'+params,
                    {credentials:'omit',signal:AbortSignal.timeout(8000)});
                if (response.ok) return await response.json();
            } catch {}
        }
        return [];
    }

    async function searchWeb() {
        const route = 'https://onlineradiobox.com/'+city.country.toLowerCase()+'/';
        const results = new Set([route+encodeURIComponent(city.name).replace(/%20/g,'-')]);
        for (const words of terms) {
            if (stopped()) break;
            const query = [city.name,countryName(city.country),words].join(' ');
            const reply = await read('https://www.bing.com/search?format=rss&q='+encodeURIComponent(query),'page');
            if (!reply) continue;
            for (const item of parsed(reply.body,'application/xml').querySelectorAll('item')) {
                const title = item.querySelector('title')?.textContent || '';
                const snippet = item.querySelector('description')?.textContent || '';
                const source = url(item.querySelector('link')?.textContent?.trim());
                if (source && radioWords.test(title) && localName(title+' '+snippet,city)) results.add(source);
            }
        }
        return [...results].slice(0,6);
    }

    const [rows, sites] = await Promise.all([fetchCountry(),searchWeb()]);
    const local = (Array.isArray(rows)?rows:[]).filter(row =>
        Number.isFinite(row.geo_lat) && Number.isFinite(row.geo_long) &&
        distance({x:row.geo_long,y:row.geo_lat},position)<=radius &&
        distance({x:row.geo_long,y:row.geo_lat}, {latitude:city.y,longitude:city.x})<=55
    ).sort((a,b)=>Number(b.lastcheckok)-Number(a.lastcheckok)).slice(0,12);
    const pages = new Set();
    async function visit(href, station, point=city) {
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

    await Promise.all([
        (async()=>{
            for (const row of local) {
                if (stopped()) break;
                const name = String(row.name||'').trim().slice(0,90);
                if (!name) continue;
                const homepage = url(row.homepage);
                const point = {x:row.geo_long,y:row.geo_lat};
                const station = {name,stream:url(row.url_resolved||row.url),
                    source:'https://www.radio-browser.info/search?page=1&name='+encodeURIComponent(name)};
                if (!await probe(station,point) && homepage) await visit(homepage,station,point);
            }
        })(),
        (async()=>{for (const site of sites) await visit(site);})()
    ]);
    return {located:true};
}

window.discoverLocalRadio = discover;
})();
