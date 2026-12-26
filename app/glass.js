(() => {
'use strict';

const vertex = `
attribute vec2 position;
varying vec2 uv;
void main() {
    uv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
}`;

const fragment = `
precision mediump float;
varying vec2 uv;
uniform sampler2D cover;
uniform sampler2D depthMap;
uniform vec3 camera;
uniform int mode;
uniform vec2 scale;
uniform vec2 metric;
uniform vec4 waves[6];
uniform float time;
uniform vec2 sound;

float coverDetail(vec2 at, vec2 stepSize) {
    vec3 a = texture2D(cover, at - vec2(stepSize.x,0.0)).rgb;
    vec3 b = texture2D(cover, at + vec2(stepSize.x,0.0)).rgb;
    vec3 c = texture2D(cover, at - vec2(0.0,stepSize.y)).rgb;
    vec3 d = texture2D(cover, at + vec2(0.0,stepSize.y)).rgb;
    vec3 contrast = max(abs(a-b),abs(c-d));
    return smoothstep(0.035,0.27,max(contrast.r,max(contrast.g,contrast.b)));
}

void main() {
    vec2 original = (uv - 0.5) * scale + 0.5;
    if (any(lessThan(original,vec2(0.0))) || any(greaterThan(original,vec2(1.0)))) {
        gl_FragColor = vec4(0.0);
        return;
    }
    if (mode == 2) {
        float ring=0.0;
        vec2 refraction=vec2(0.0);
        for(int i=0;i<2;i++){
            vec4 wave=waves[i];
            vec2 delta=(uv-wave.xy)*metric;
            float distance=length(delta);
            float radius=0.025+wave.z*0.68;
            float front=distance-radius;
            float spread=smoothstep(0.025,0.82,radius);
            float core=front/mix(0.029,0.102,spread);
            float tail=(front+mix(0.026,0.073,spread))/mix(0.054,0.146,spread);
            float crest=exp(-core*core);
            ring+=(crest*0.73+exp(-tail*tail)*0.27)*wave.w;
            float bend=front/0.036;
            refraction+=delta/max(0.016,distance)*sin(bend*1.7)*exp(-bend*bend)*wave.w;
        }
        if(ring<0.012){
            gl_FragColor=texture2D(cover,original);
            return;
        }
        float inset=smoothstep(0.0,0.030,min(min(original.x,original.y),min(1.0-original.x,1.0-original.y)));
        vec2 refracted=original+refraction*inset*0.006*scale/metric;
        vec4 base=texture2D(cover,refracted);
        float detail=coverDetail(refracted,0.0033*scale/metric);
        vec3 weights=vec3(0.2126,0.7152,0.0722);
        float luma=dot(base.rgb,weights);
        vec3 chroma=base.rgb-vec3(luma);
        float positive=max(chroma.r,max(chroma.g,chroma.b));
        float negative=-min(chroma.r,min(chroma.g,chroma.b));
        vec3 lightTint=mix(vec3(0.62,0.79,1.0),base.rgb,0.48);
        vec3 light=(1.0-base.rgb)*lightTint*(detail*min(ring*.89,0.75));
        float targetLuma=luma+0.50*dot(light,weights);
        float gamut=min((1.0-targetLuma)/max(positive,0.0001),targetLuma/max(negative,0.0001));
        float fromCenter=length((uv-vec2(0.50,0.47))*metric);
        float colorStrength=mix(0.18,1.48,smoothstep(0.065,0.57,fromCenter));
        float saturation=1.0+min(ring,1.0)*colorStrength*(0.55+detail*1.30);
        vec3 color=vec3(targetLuma)+chroma*min(saturation,gamut);
        gl_FragColor=vec4(color,base.a);
        return;
    }
    if (mode == 1) {
        float depth = texture2D(depthMap, original).r;
        vec2 fromCenter = uv - vec2(0.5, 0.47);
        // Pull the near planes farther across the screen than the background.
        vec2 motion = (camera.xy + fromCenter * camera.z) * (0.17 + depth * 1.18);
        vec2 limit = vec2(0.002);
        gl_FragColor = texture2D(cover, clamp(original - motion * scale, limit, 1.0 - limit));
        return;
    }
    vec2 offset = vec2(0.0);
    float edge = 0.0;
    for(int i = 0; i < 6; i++) {
        vec4 wave = waves[i];
        vec2 delta = (uv - wave.xy) * metric;
        float distance = length(delta);
        float speed = i < 2 ? 0.72 : (i < 4 ? 0.88 : 1.13);
        float front = distance - (0.025 + wave.z * speed);
        float scale = i < 2 ? 0.125 : (i < 4 ? 0.090 : 0.055);
        float width = front / (scale + wave.z * 0.04);
        float envelope = exp(-width * width);
        float refraction = sin(front * (i < 2 ? 34.0 : (i < 4 ? 48.0 : 63.0))) * envelope * wave.w;
        vec2 normal = delta / max(distance, 0.015);
        offset += normal * refraction * 0.036 / metric;
        edge += envelope * wave.w;
    }
    vec2 drift = vec2(sin(uv.y * 7.0 + time * 0.8), cos(uv.x * 6.0 - time * 0.65));
    offset += drift * sound.x * 0.0045;
    offset *= min(1.0,0.058/max(length(offset),0.001));
    float margin = smoothstep(0.0, 0.032, min(min(uv.x, uv.y), min(1.0-uv.x, 1.0-uv.y)));
    vec2 sampleAt = (uv - 0.5 + offset * margin) * scale + 0.5;
    vec2 split = (offset + 0.004 * drift) * (0.32 * sound.y * min(edge, 1.0) * margin) * scale;
    vec4 base = texture2D(cover, sampleAt);
    gl_FragColor = vec4(texture2D(cover, sampleAt + split).r, base.g,
                        texture2D(cover, sampleAt - split).b, base.a);
}`;

function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const message = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(message);
    }
    return shader;
}

function estimateDepth(image) {
    const map=document.createElement('canvas');
    const ratio=image.naturalWidth/image.naturalHeight;
    const size=112;
    map.width=Math.max(20,Math.round(size*Math.min(ratio,1)));
    map.height=Math.max(20,Math.round(size*Math.min(1/ratio,1)));
    const {width,height}=map;
    const context=map.getContext('2d',{willReadFrequently:true});
    if(!context)return null;
    let source;
    try{
        context.drawImage(image,0,0,width,height);
        source=context.getImageData(0,0,width,height);
    }catch{return null}
    const pixels=source.data;
    const raw=new Float32Array(width*height);
    const clamp=value=>Math.max(0,Math.min(1,value));
    let edgeRed=0,edgeGreen=0,edgeBlue=0,edgeCount=0;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        if(x>=3&&y>=3&&x<width-3&&y<height-3)continue;
        const index=4*(y*width+x);
        if(pixels[index+3]<64)continue;
        edgeRed+=pixels[index];edgeGreen+=pixels[index+1];edgeBlue+=pixels[index+2];edgeCount++;
    }
    edgeCount=Math.max(1,edgeCount);
    edgeRed/=edgeCount;edgeGreen/=edgeCount;edgeBlue/=edgeCount;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const index=y*width+x,p=index*4;
        const r=pixels[p],g=pixels[p+1],b=pixels[p+2];
        const saturation=(Math.max(r,g,b)-Math.min(r,g,b))/255;
        const separation=Math.hypot(r-edgeRed,g-edgeGreen,b-edgeBlue)/355;
        const cx=x/(width-1)-.5,cy=y/(height-1)-.62;
        const subject=Math.exp(-(cx*cx*6+cy*cy*4));
        const ground=y/(height-1);
        raw[index]=clamp(.05+.26*ground+.28*subject+.21*separation+.17*saturation);
    }
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        let total=0,weight=0;
        for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
            const row=Math.max(0,Math.min(height-1,y+dy)),col=Math.max(0,Math.min(width-1,x+dx));
            const w=3-Math.max(Math.abs(dx),Math.abs(dy));
            total+=raw[row*width+col]*w;weight+=w;
        }
        const p=4*(y*width+x);
        pixels[p]=pixels[p+1]=pixels[p+2]=Math.round(255*total/weight);
        pixels[p+3]=255;
    }
    context.putImageData(source,0,0);
    return map;
}

function initTexture(gl,unit) {
    const texture=gl.createTexture();
    gl.activeTexture(unit);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    for(const param of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
    for(const param of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,param,gl.LINEAR);
    return texture;
}

function glassOnset(source,energy,now,dt){
    source.fast+=(energy-source.fast)*(1-Math.exp(-dt/.045));
    source.mean+=(energy-source.mean)*(1-Math.exp(-dt/.42));
    const rise=source.fast-source.mean;
    if(rise<source.threshold*.28)source.armed=true;
    if(!source.armed||rise<source.threshold||now-source.last<source.interval)return 0;
    source.armed=false;
    source.last=now;
    return Math.min(source.strength,source.strength*(.57+rise*2.2));
}

function create(canvas) {
    const gl = canvas.getContext('webgl', {alpha:true, antialias:false});
    if (!gl) return null;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = compile(gl, type, source);
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const geometry = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, geometry);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const texture=initTexture(gl,gl.TEXTURE0);
    const depthTexture=initTexture(gl,gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    const uniform = Object.fromEntries(['cover','depthMap','camera','mode','scale','metric','waves[0]','time','sound']
        .map(name => [name, gl.getUniformLocation(program, name)]));
    gl.uniform1i(uniform.cover, 0);
    gl.uniform1i(uniform.depthMap, 1);

    let currentImage='', imageRatio=1, loaded=false, depthReady=false;
    const sources=[
        {x:-.065,y:-.045},
        {x:.50,y:1.075,threshold:.031,interval:230,strength:.74},
        {x:1.065,y:-.045,threshold:.026,interval:245,strength:.60}
    ];
    const values=new Float32Array(sources.length*8);
    let lastFrame=0,exposureCount=0,lastLightWave=-Infinity;
    const exposures=[];
    for(const source of sources){source.waves=[];source.count=0}
    return {
        reset(){
            lastFrame=0;exposureCount=0;lastLightWave=-Infinity;exposures.length=0;
            for(const source of sources){
                source.waves.length=0;
                source.count=source.fast=source.mean=0;
                source.last=-Infinity;
                source.armed=true;
            }
        },
        counts(){return sources.map(source=>source.count)},
        exposureCount(){return exposureCount},
        draw(image,width,height,time,signal,fit,mode){
            if (gl.isContextLost()) return false;
            const key=image.currentSrc||image.src;
            if (key!==currentImage) {
                currentImage=key;
                this.reset();
                loaded=false;depthReady=false;
                try {
                    gl.activeTexture(gl.TEXTURE0);
                    gl.bindTexture(gl.TEXTURE_2D,texture);
                    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
                    loaded=gl.getError()===gl.NO_ERROR;
                    imageRatio=image.naturalWidth/image.naturalHeight;
                } catch {}
            }
            if (!loaded) return false;
            if(mode==='diorama'&&!depthReady){
                const depth=estimateDepth(image);
                if(!depth)return false;
                gl.activeTexture(gl.TEXTURE1);
                gl.bindTexture(gl.TEXTURE_2D,depthTexture);
                gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,depth);
                depthReady=true;
            }
            if (canvas.width!==width || canvas.height!==height) {
                canvas.width=width;canvas.height=height;
            }
            values.fill(0);
            if(mode==='exposure'){
                if(signal.bassHit>0&&time-lastLightWave>=355){
                    lastLightWave=time;
                    exposureCount++;
                    exposures.push({time,strength:signal.bassHit});
                    if(exposures.length>2)exposures.shift();
                }
                while(exposures.length&&time-exposures[0].time>1400)exposures.shift();
                exposures.forEach((trace,i)=>{
                    const age=(time-trace.time)/1000;
                    const life=1-age/1.4;
                    const onset=Math.min(1,age/.045);
                    values.set([.50,.47,age,trace.strength*onset*life**.85],i*4);
                });
            }
            if(mode==='glass'){
                const dt=lastFrame?Math.min(.07,(time-lastFrame)/1000):.033;
                lastFrame=time;
                const impacts=[signal.bassHit,
                    glassOnset(sources[1],signal.midEnergy,time,dt),
                    glassOnset(sources[2],signal.highEnergy,time,dt)];
                sources.forEach((source,i)=>{
                    if(impacts[i]>0){
                        source.count++;
                        source.waves.push({time,strength:impacts[i]});
                        if(source.waves.length>2)source.waves.shift();
                    }
                    while(source.waves.length&&time-source.waves[0].time>1450)source.waves.shift();
                    source.waves.forEach((wave,j)=>{
                        const age=(time-wave.time)/1000;
                        values.set([source.x,source.y,age,wave.strength*Math.exp(-age*.98)],(i*2+j)*4);
                    });
                });
            }
            const aspect=width/height;
            const fitScale=fit==='contain'?Math.max:Math.min;
            gl.viewport(0,0,width,height);
            gl.uniform2f(uniform.scale, fitScale(1,aspect/imageRatio), fitScale(1,imageRatio/aspect));
            gl.uniform2f(uniform.metric, Math.max(1,aspect),Math.max(1,1/aspect));
            gl.uniform4fv(uniform['waves[0]'],values);
            gl.uniform1f(uniform.time,time/1000);
            gl.uniform2f(uniform.sound,signal.mids,signal.highs);
            gl.uniform1i(uniform.mode,mode==='exposure'?2:mode==='diorama'?1:0);
            const drift=Math.min(1,signal.mids*1.55);
            gl.uniform3f(uniform.camera,
                Math.sin(time/2700)*drift*.022,
                Math.cos(time/3650)*drift*.009,
                signal.cameraPush*.085);
            gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
            return true;
        }
    };
}
window.inPumpGlass = canvas => {
    try{return create(canvas)}catch(error){console.warn('Artwork glass unavailable',error);return null}
};
})();
