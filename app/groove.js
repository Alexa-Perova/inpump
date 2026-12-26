(() => {
'use strict';

const circle=Math.PI*2;
const turnSeconds=6;
const scratchStart=.986,scratchTravel=.663;
const referenceDiscScale=.925;
const referenceSize=1254;
const referenceDisc={x:563,y:622,radius:488};
const referencePivot={x:1087,y:272};
const referenceSpindle={x:565,y:615,radius:19};
const referenceNeedle={x:1059,y:965};
const referenceLength=Math.hypot(referenceNeedle.x-referencePivot.x,referenceNeedle.y-referencePivot.y);
const parkedReferenceAngle=Math.atan2(referenceNeedle.y-referencePivot.y,referenceNeedle.x-referencePivot.x);

function paintPlinth(canvas,width,height,texture,framed){
    canvas.width=width;canvas.height=height;
    const c=canvas.getContext('2d');
    const edge=Math.max(3,Math.round(Math.min(width,height)*.012));
    c.fillStyle='#1c2127';c.fillRect(0,0,width,height);
    if(texture.complete&&texture.naturalWidth){
        const fit=Math.max(width/texture.naturalWidth,height/texture.naturalHeight);
        const w=texture.naturalWidth*fit,h=texture.naturalHeight*fit;
        c.filter='grayscale(1)';
        c.drawImage(texture,(width-w)/2,(height-h)/2,w,h);
        c.filter='none';
    }
    const glazing=c.createLinearGradient(0,0,width,height);
    glazing.addColorStop(0,'#2530443f');
    glazing.addColorStop(.52,'#05070b69');
    glazing.addColorStop(1,'#080b11a0');
    c.fillStyle=glazing;c.fillRect(0,0,width,height);
    c.fillStyle='rgb(0 0 0 / .12)';c.fillRect(0,0,width,height);
    if(framed)paintRecess(c,width,height,edge);
}

const reflectionZones=[
    {x:-.91,y:-.15,upper:203,lower:162,band:0,width:.64,height:1.22},
    {x:.91,y:-.11,upper:307,lower:251,band:2,width:.61,height:1.19}
];
function paintUnderlight(c,x,y,radius,phase,levels){
    c.save();c.translate(x,y);
    c.globalCompositeOperation='screen';
    reflectionZones.forEach((zone,i)=>{
        const energy=levels[zone.band]*.62+levels[1]*.38;
        const tint=Math.sin(phase*Math.PI/180+i*1.7)*29;
        const intensity=.30+energy*.51;

        // Two soft reflections on the faceplate. The color changes independently of the disc.
        c.save();
        c.beginPath();
        c.ellipse(radius*zone.x,radius*zone.y,radius*zone.width,radius*zone.height,0,0,circle);
        c.clip();
        c.translate(radius*zone.x,radius*zone.y);
        c.scale(radius*zone.width,radius*zone.height);
        const glow=c.createRadialGradient(0,0,0,0,0,1);
        glow.addColorStop(0,'hsl('+(zone.upper+tint)+' 89% 53% / '+intensity+')');
        glow.addColorStop(.40,'hsl('+((zone.upper+zone.lower)*.5+tint)+' 86% 50% / '+(intensity*.48)+')');
        glow.addColorStop(.67,'hsl('+(zone.lower+tint)+' 86% 50% / '+(intensity*.19)+')');
        glow.addColorStop(1,'hsl('+(zone.lower+tint)+' 86% 50% / 0)');
        c.fillStyle=glow;c.fillRect(-1,-1,2,2);
        c.restore();
    });
    c.restore();
}

function discPalette(image){
    const neutral=[[156,164,172]];
    const sample=document.createElement('canvas');
    sample.width=sample.height=48;
    const c=sample.getContext('2d',{willReadFrequently:true});
    if(!c)return neutral;
    let pixels;
    try{
        const fit=48/Math.min(image.naturalWidth,image.naturalHeight);
        const w=image.naturalWidth*fit,h=image.naturalHeight*fit;
        c.drawImage(image,(48-w)/2,(48-h)/2,w,h);
        pixels=c.getImageData(0,0,48,48).data;
    }catch{return neutral}
    const bins=Array.from({length:24},(_,index)=>({index,weight:0,rgb:[0,0,0]}));
    const washed=[0,0,0];
    let washedWeight=0;
    for(let i=0;i<pixels.length;i+=4){
        const channels=[pixels[i],pixels[i+1],pixels[i+2]];
        const [r,g,b]=channels;
        const max=Math.max(r,g,b),min=Math.min(r,g,b),chroma=max-min;
        if(max<35||pixels[i+3]<192)continue;
        washedWeight+=max;
        for(let j=0;j<3;j++)washed[j]+=channels[j]*max;
        if(chroma<28)continue;
        const value=max===r?(g-b)/chroma:max===g?2+(b-r)/chroma:4+(r-g)/chroma;
        const hue=(value*60+360)%360;
        const weight=(chroma/255)**2.45*(.52+max/530);
        const bin=bins[Math.round(hue/15)%24];
        bin.weight+=weight;
        for(let j=0;j<3;j++)bin.rgb[j]+=channels[j]*weight;
    }
    const selected=[];
    for(const bin of bins.sort((a,b)=>b.weight-a.weight)){
        if(bin.weight<.36||selected.length===5)break;
        if(selected.some(other=>Math.min(Math.abs(other.index-bin.index),24-Math.abs(other.index-bin.index))<3))continue;
        selected.push(bin);
    }
    const normalize=rgb=>{
        const gain=Math.min(3,232/Math.max(1,...rgb));
        return rgb.map(channel=>Math.round(14+channel*gain*.94));
    };
    if(!selected.length)return washedWeight?[normalize(washed.map(value=>value/washedWeight))]:neutral;
    return selected.map(bin=>normalize(bin.rgb.map(value=>value/bin.weight)));
}

function paletteColor(palette,position){
    const index=position*palette.length;
    const a=palette[Math.floor(index)%palette.length],b=palette[(Math.floor(index)+1)%palette.length];
    const blend=index%1;
    const mix=blend*blend*(3-2*blend);
    return a.map((value,i)=>Math.round(value+(b[i]-value)*mix)).join(' ');
}

// Each sector follows its own frequency envelope. Its pulse decays independently.
const reflectionBands=[4,6,2,7,3,0,5,1];
function updateReflections(bands,input,beat,previousBeat,dt,bloom){
    let commonOnset=0,peakOnset=0;
    bloom.cooldown=Math.max(0,bloom.cooldown-dt);
    for(let i=0;i<bands.length;i++){
        const state=bands[i];
        const last=state.fast;
        state.fast+=(input[i]-state.fast)*(1-Math.exp(-dt/.055));
        state.mean+=(state.fast-state.mean)*(1-Math.exp(-dt/.64));
        state.onset=Math.max(0,state.fast-last)+Math.max(0,state.fast-state.mean)*.07;
        commonOnset+=state.onset;
        peakOnset=Math.max(peakOnset,state.onset);
    }
    commonOnset/=bands.length;
    for(const state of bands){
        state.pulse*=Math.exp(-dt/.16);
        state.bloom*=Math.exp(-dt/.22);
        state.recent*=Math.exp(-dt/1.4);
        const accent=Math.max(0,state.onset-Math.max(commonOnset*1.15,peakOnset*.59));
        if(state.fast>.10&&accent>.012)state.pulse=Math.max(state.pulse,Math.min(1,.19+accent*7.8));
    }
    const kick=beat>previousBeat+.13;
    if(kick){
        const bass=bands[0].fast>=bands[1].fast?bands[0]:bands[1];
        bass.pulse=Math.max(bass.pulse,beat*.87);
    }
    const impact=Math.max(kick?beat:0,Math.min(1,peakOnset*3.8));
    if(impact>.56&&bloom.cooldown===0){
        let best=null,bestScore=-Infinity;
        for(const state of bands){
            const score=state.onset*1.9+state.fast*.10-state.recent*.78;
            if(score>bestScore){best=state;bestScore=score}
        }
        best.bloom=Math.max(best.bloom,impact);
        best.recent=1;
        bloom.cooldown=.16;
    }
}
function prepareReflectionMask(mask,width,height,x,y,radius,wide=false){
    mask.width=Math.ceil(width/2);
    mask.height=Math.ceil(height/2);
    const ink=mask.getContext('2d');
    ink.setTransform(mask.width/width,0,0,mask.height/height,0,0);
    const falloff=ink.createRadialGradient(x,y,radius*.94,x,y,radius*(wide?3:1.44));
    const stops=wide
        ? [[0,0],[.065,.68],[.14,.79],[.27,.55],[.43,.27],[.68,.075],[1,0]]
        : [[0,.08],[.12,.96],[.25,1],[.38,.66],[.57,.25],[.79,.055],[1,0]];
    for(const [position,alpha] of stops)falloff.addColorStop(position,'rgb(255 255 255 / '+alpha+')');
    ink.fillStyle=falloff;ink.fillRect(0,0,width,height);
}

function paintReferenceLight(c,layer,reflectionMask,x,y,phase,bands,palette,wide=false){
    const {width,height}=c.canvas;
    const lightWidth=Math.ceil(width/2),lightHeight=Math.ceil(height/2);
    if(layer.width!==lightWidth||layer.height!==lightHeight){
        layer.width=lightWidth;
        layer.height=lightHeight;
    }
    const ink=layer.getContext('2d');
    ink.setTransform(lightWidth/width,0,0,lightHeight/height,0,0);
    ink.clearRect(0,0,width,height);

    // One circular light field: colors and band intensity vary around its azimuth.
    const hue=ink.createConicGradient(-Math.PI/2,x,y);
    for(let i=0;i<=reflectionBands.length;i++){
        const slot=i%reflectionBands.length;
        const state=bands[reflectionBands[slot]];
        const opacity=wide
            ? .73*smoothStep((state.bloom-.12)/.88)
            : Math.min(1,.16+state.fast*.06+state.pulse*.91);
        const color=paletteColor(palette,phase/360+slot/reflectionBands.length)
            .split(' ').map(Number);
        const greenCast=Math.max(0,color[1]-Math.max(color[0],color[2]));
        if(slot<=2)color[1]-=Math.round(greenCast*.8);

        hue.addColorStop(i/reflectionBands.length,'rgb('+color.join(' ')+' / '+opacity+')');
    }
    ink.fillStyle=hue;ink.fillRect(0,0,width,height);

    ink.globalCompositeOperation='destination-in';
    ink.drawImage(reflectionMask,0,0,width,height);
    ink.globalCompositeOperation='source-over';

    c.save();
    c.globalCompositeOperation='screen';
    c.drawImage(layer,0,0,width,height);
    c.restore();
}

function smoothStep(value){
    const t=Math.max(0,Math.min(1,value));
    return t*t*(3-2*t);
}

function armPose(radius,progress,landing,scratch=false,reference=false){
    const ratio=radius/(referenceDisc.radius*referenceDiscScale);
    const pivotX=reference?(referencePivot.x-referenceDisc.x)*ratio:radius*1.12;
    const pivotY=reference?(referencePivot.y-referenceDisc.y)*ratio:-radius*.69;
    const pivotDistance=Math.hypot(pivotX,pivotY);
    const length=reference?referenceLength*ratio:radius*1.26;
    const contactRadius=radius*(scratch?scratchStart-scratchTravel*progress:.88-.55*progress);
    const pivotAngle=Math.atan2(pivotY,pivotX);
    const intersection=(pivotDistance**2+contactRadius**2-length**2)/(2*pivotDistance*contactRadius);
    const contactAngle=pivotAngle+Math.acos(Math.max(-1,Math.min(1,intersection)));
    const needleX=Math.cos(contactAngle)*contactRadius;
    const needleY=Math.sin(contactAngle)*contactRadius;
    const contactDirection=Math.atan2(needleY-pivotY,needleX-pivotX);
    const parkedDirection=reference?parkedReferenceAngle:1.49;
    const sweep=smoothStep(landing/.57);
    const direction=parkedDirection+(contactDirection-parkedDirection)*sweep;
    return {pivotX,pivotY,length,direction,contactRadius,contactAngle};
}

function paintTonearm(c,x,y,radius,progress,landing,scratch){
    const arm=armPose(radius,progress,landing,scratch);
    const unit=radius*.010;
    const contact=smoothStep((landing-.57)/.43);
    c.save();c.translate(x+arm.pivotX,y+arm.pivotY);
    const metal=c.createConicGradient(-.43,0,0);
    metal.addColorStop(0,'#626770');metal.addColorStop(.18,'#3d4146');
    metal.addColorStop(.39,'#22262c');metal.addColorStop(.60,'#4d535b');
    metal.addColorStop(.76,'#292d32');metal.addColorStop(1,'#626770');
    c.shadowColor='#000b';c.shadowBlur=unit*3;c.shadowOffsetY=unit*2;
    c.beginPath();c.arc(0,0,unit*9.2,0,circle);c.fillStyle='#1b1e24';c.fill();
    c.shadowBlur=c.shadowOffsetY=0;
    c.rotate(arm.direction);
    const lift=1-contact;
    const height=-radius*.06*lift/arm.length;
    c.transform(1+Math.sin(arm.direction)*height,Math.cos(arm.direction)*height,0,1,0,0);
    const tube=c.createLinearGradient(0,-unit*3,0,unit*3);
    tube.addColorStop(0,'#25282c');tube.addColorStop(.25,'#687078');
    tube.addColorStop(.42,'#a1a5aa');tube.addColorStop(.65,'#42464a');tube.addColorStop(1,'#15181c');
    c.fillStyle=tube;c.fillRect(-unit*12,-unit*3,unit*14,unit*6);
    c.fillStyle='#777c80';c.fillRect(-unit*12,-unit*3,unit*1.1,unit*6);
    c.beginPath();c.moveTo(unit*2,0);c.lineTo(arm.length-unit*6.5,0);
    c.lineCap='round';
    c.shadowBlur=unit*(2+3*(1-landing));c.shadowOffsetY=unit*(1.6+6*(1-landing));
    c.shadowColor='#0009';c.lineWidth=unit*3.25;c.strokeStyle='#15191e';c.stroke();
    c.shadowBlur=c.shadowOffsetY=0;
    c.lineWidth=unit*2.55;c.strokeStyle=tube;c.stroke();
    c.beginPath();c.arc(0,0,unit*6.8,0,circle);c.fillStyle=metal;c.fill();
    c.strokeStyle='#a9b1b447';c.lineWidth=unit*.55;c.stroke();
    c.beginPath();c.arc(0,0,unit*5.8,0,circle);c.strokeStyle='#10171c55';c.stroke();

    const head=arm.length-unit*8.6;
    const cartridge=c.createLinearGradient(head,-unit*2.4,arm.length,unit*1.7);
    cartridge.addColorStop(0,'#65686a');cartridge.addColorStop(.47,'#363a3f');cartridge.addColorStop(1,'#171b21');
    c.beginPath();c.moveTo(head,-unit*2.2);
    c.lineTo(arm.length-unit*2,-unit*1.7);c.lineTo(arm.length-unit*.5,unit*.4);
    c.lineTo(arm.length-unit*2.5,unit*2);c.lineTo(head-unit*1.3,unit*1.7);
    c.closePath();c.fillStyle=cartridge;c.fill();
    c.lineWidth=unit*.42;c.strokeStyle='#90989b7a';c.stroke();
    if(contact>.88){
        c.beginPath();c.arc(arm.length,0,Math.max(.55,unit*.45),0,circle);
        c.fillStyle='#c1c4c3';c.fill();
    }
    c.restore();
}

function paintNameplate(c,width,height,pivotX){
    const scale=Math.min(width,height)/330;
    const brand=document.querySelector('#windowBar strong, #deck .plate strong');
    const style=brand?getComputedStyle(brand):null;
    const text=brand?.firstChild?.textContent.trim().slice(0,3)||'inP';
    const x=Math.min(width-32*scale,pivotX)-5*scale-5;
    c.save();
    c.translate(x,height*.878);
    c.scale(scale,scale);
    c.beginPath();c.roundRect(-23,-10,46,20,2.6);
    c.fillStyle='#171a1e';c.fill();
    c.beginPath();c.roundRect(-22.25,-9.25,44.5,18.5,2);
    const bevel=c.createLinearGradient(0,-10,0,10);
    bevel.addColorStop(0,'#b8b6b0');
    bevel.addColorStop(.36,'#696967');
    bevel.addColorStop(1,'#303133');
    c.fillStyle=bevel;c.fill();

    const face=c.createLinearGradient(-8,-10,8,10);
    face.addColorStop(0,'#a29d94');
    face.addColorStop(.55,'#8b877f');
    face.addColorStop(1,'#6d6b66');
    c.beginPath();c.roundRect(-22,-9,44,18,1.8);
    c.fillStyle=face;c.fill();
    c.save();c.clip();
    for(let row=0;row<18;row++){
        c.fillStyle=row%3===0?'#f6f0e219':'#17181914';
        c.fillRect(-22,row-9,44,.35);
    }
    c.restore();
    c.font=(style?.fontStyle||'italic')+' '+(style?.fontWeight||'700')+' 14px '+(style?.fontFamily||'Arial');
    c.textBaseline='middle';c.textAlign='center';
    c.fillStyle='#d6d1c869';c.fillText(text,0,1.3);
    c.fillStyle='#302f2d';c.fillText(text,0,.65);
    c.restore();
}

function paintRecess(c,width,height,rim){
    function wall(points,gradient){
        c.beginPath();
        points.forEach(([x,y],i)=>c[i?'lineTo':'moveTo'](x,y));
        c.closePath();c.fillStyle=gradient;c.fill();
    }
    const top=c.createLinearGradient(0,0,0,rim);
    top.addColorStop(0,'#242a2f');top.addColorStop(.38,'#171d21');top.addColorStop(1,'#080b0f');
    wall([[0,0],[width,0],[width-rim,rim],[rim,rim]],top);
    const left=c.createLinearGradient(0,0,rim,0);
    left.addColorStop(0,'#262c31');left.addColorStop(.42,'#1a2025');left.addColorStop(1,'#090d11');
    wall([[0,0],[rim,rim],[rim,height-rim],[0,height]],left);
    const right=c.createLinearGradient(width,0,width-rim,0);
    right.addColorStop(0,'#23292e');right.addColorStop(.46,'#2c343a');right.addColorStop(1,'#20262b');
    wall([[width,0],[width,height],[width-rim,height-rim],[width-rim,rim]],right);
    const bottom=c.createLinearGradient(0,height,0,height-rim);
    bottom.addColorStop(0,'#22272d');bottom.addColorStop(.46,'#354047');bottom.addColorStop(1,'#252e34');
    wall([[0,height],[rim,height-rim],[width-rim,height-rim],[width,height]],bottom);

    c.lineWidth=1;
    c.beginPath();c.moveTo(rim-.5,height-rim-.5);c.lineTo(rim-.5,rim-.5);c.lineTo(width-rim-.5,rim-.5);
    c.strokeStyle='#05080c99';c.stroke();
    c.beginPath();c.moveTo(width-rim+.5,rim+.5);c.lineTo(width-rim+.5,height-rim+.5);
    c.lineTo(rim+.5,height-rim+.5);c.strokeStyle='#b2c0c42a';c.stroke();
}

// The settled arm shadow is a reusable strip; the landing shadow still changes with lift.
let seatedShadow;
function paintSeatedShadow(c,direction){
    const margin=38;
    if(!seatedShadow){
        seatedShadow=document.createElement('canvas');
        seatedShadow.width=Math.ceil(referenceLength+margin*2);
        seatedShadow.height=margin*2;
        const shadow=seatedShadow.getContext('2d');
        shadow.lineCap='round';
        const shaft=shadow.createLinearGradient(margin,0,margin+referenceLength,0);
        shaft.addColorStop(0,'#0008');
        shaft.addColorStop(.47,'#0006');
        shaft.addColorStop(1,'#0005');
        shadow.beginPath();shadow.moveTo(margin,margin);
        shadow.lineTo(margin+referenceLength-7,margin);
        shadow.filter='blur(8px)';shadow.strokeStyle='#0005';shadow.lineWidth=24;shadow.stroke();
        shadow.filter='blur(4px)';shadow.strokeStyle=shaft;shadow.lineWidth=11;shadow.stroke();
        shadow.fillStyle='#0005';
        shadow.beginPath();shadow.ellipse(margin+referenceLength-6,margin,8,4,0,0,circle);shadow.fill();
    }
    c.save();
    c.translate(referencePivot.x+8,referencePivot.y+10);
    c.rotate(direction);
    c.drawImage(seatedShadow,-margin,-margin);
    c.restore();
}

function paintArmContact(c,factor,direction,landing){
    const {x,y}=referencePivot;
    const tipX=x+Math.cos(direction)*referenceLength;
    const tipY=y+Math.sin(direction)*referenceLength;

    if(landing===1){
        paintSeatedShadow(c,direction);
    }else{
        // A broad, low-opacity shaft shadow separated from the smaller contact shadow at the tip.
        c.save();
        c.filter='blur('+Math.max(.6,8*factor)+'px)';
        c.strokeStyle='rgb(0 0 0 / '+(.34+(1-landing)*.06)+')';
        c.lineWidth=24;c.lineCap='round';
        c.beginPath();
        c.moveTo(x+12,y+15);
        c.lineTo(tipX+5+(1-landing)*13,tipY+3+(1-landing)*14);
        c.stroke();
        c.restore();

        c.save();
        const lift=1-landing;
        const shaft=c.createLinearGradient(x,y,tipX,tipY);
        shaft.addColorStop(0,'#0008');shaft.addColorStop(.47,'#0006');
        shaft.addColorStop(1,'rgb(0 0 0 / '+(.34- lift*.18)+')');
        c.filter='blur('+Math.max(.45,(4+lift*3)*factor)+'px)';
        c.strokeStyle=shaft;c.lineWidth=11;c.lineCap='round';
        c.beginPath();c.moveTo(x+8,y+11);c.lineTo(tipX+3+lift*8,tipY+2+lift*10);c.stroke();
        if(landing>.75){
            c.fillStyle='rgb(0 0 0 / '+(landing*.29)+')';
            c.beginPath();c.ellipse(tipX+3,tipY+3,8,4,direction,0,circle);c.fill();
        }
        c.restore();
    }

    const socketX=1106,socketY=277;
    const contact=c.createRadialGradient(socketX+6,socketY+9,51,socketX+6,socketY+9,84);
    contact.addColorStop(0,'#0009');contact.addColorStop(.57,'#0005');contact.addColorStop(1,'#0000');
    c.fillStyle=contact;
    c.beginPath();c.arc(socketX+6,socketY+9,84,0,circle);c.fill();
    const mount=c.createLinearGradient(socketX-54,socketY-52,socketX+54,socketY+61);
    mount.addColorStop(0,'#686968');
    mount.addColorStop(.21,'#414346');
    mount.addColorStop(.65,'#252729');
    mount.addColorStop(1,'#161719');
    c.fillStyle=mount;
    c.beginPath();c.arc(socketX,socketY,66,0,circle);c.fill();
    c.lineWidth=1.5;c.strokeStyle='#aeb0ac32';c.stroke();
    c.beginPath();c.arc(socketX,socketY,61.5,0,circle);
    c.lineWidth=2.2;c.strokeStyle='#0d1012a3';c.stroke();
    c.beginPath();c.arc(socketX,socketY,64.9,-2.45,-1.37);
    c.lineWidth=1.35;c.strokeStyle='#f2e6d842';c.stroke();
}

function paintPlatter(c,x,y,radius){
    const edge=radius+Math.max(5,radius*.061);
    const bevelWidth=Math.max(2,radius*.018);
    const opening=edge+bevelWidth;
    const inset=c.createLinearGradient(x-opening,y-opening,x+opening,y+opening);
    inset.addColorStop(0,'#1b2129');
    inset.addColorStop(.42,'#222a34');
    inset.addColorStop(.76,'#343e49');
    inset.addColorStop(1,'#505c69');
    c.beginPath();c.arc(x,y,edge+bevelWidth/2,0,circle);
    c.lineWidth=bevelWidth;
    c.strokeStyle=inset;c.stroke();

    const top=c.createLinearGradient(x,y-edge,x,y+edge);
    top.addColorStop(0,'#1c2530');
    top.addColorStop(.31,'#0c1119');
    top.addColorStop(.72,'#070a10');
    top.addColorStop(1,'#131923');
    c.beginPath();c.arc(x,y,edge,0,circle);
    c.fillStyle=top;c.fill();

    const glint=c.createLinearGradient(x-edge,y-edge,x+edge,y);
    glint.addColorStop(0,'#adcced00');
    glint.addColorStop(.35,'#adcced46');
    glint.addColorStop(.77,'#adcced00');
    c.beginPath();c.arc(x,y,edge-.45,-2.9,-.58);
    c.lineWidth=.85;c.strokeStyle=glint;c.stroke();

    // A fixed clip bridges the chassis and glass. The record masks its inner tip.
    const tab=Math.max(1,radius/145);
    c.save();
    c.translate(x,y);
    c.rotate(2.55);
    c.translate(edge,0);
    c.scale(tab,tab);
    const clipStart=(radius-edge)/tab-2;
    c.beginPath();
    c.roundRect(clipStart,-3.8,5-clipStart,7.6,1.25);
    c.fillStyle='#080c12';c.fill();
    c.beginPath();
    c.roundRect(clipStart+.65,-3.15,4.35-clipStart,6.3,.65);
    c.fillStyle='#151b24';c.fill();
    c.beginPath();c.moveTo(clipStart+1,-3.16);c.lineTo(3.86,-3.16);
    c.quadraticCurveTo(4.42,-3.16,4.42,-2.61);
    c.lineWidth=.6;c.strokeStyle='#a3b4cb3d';c.stroke();
    c.restore();


}

function paintCenterLabel(c,x,y,radius){
    const label=radius*.265;
    c.lineWidth=Math.max(.65,radius*.006);
    c.beginPath();c.arc(x,y,label,0,circle);
    c.strokeStyle='#151a212e';c.stroke();
    c.beginPath();c.arc(x,y,label-.8,-2.76,-.75);
    c.strokeStyle='#d6e1ef29';c.stroke();

    const spindle=Math.max(3,radius*.033);
    c.beginPath();c.arc(x,y,spindle,0,circle);
    c.fillStyle='#83898f';c.fill();
    c.lineWidth=Math.max(.65,spindle*.22);
    c.strokeStyle='#242b33b5';c.stroke();
    c.beginPath();c.arc(x,y,spindle-c.lineWidth*.45,-2.85,-.65);
    c.strokeStyle='#d9dfe587';c.stroke();
}

function paintDiscOptics(c,x,y,radius){
    c.save();
    c.beginPath();c.arc(x,y,radius-.7,0,circle);c.clip();
    const shine=c.createLinearGradient(x-radius*.67,y-radius*.8,x+radius*.76,y+radius*.77);
    shine.addColorStop(0,'#080c150d');
    shine.addColorStop(.26,'#e3eafd00');
    shine.addColorStop(.38,'#e3eafd05');
    shine.addColorStop(.45,'#e3eafd1b');
    shine.addColorStop(.56,'#e3eafd06');
    shine.addColorStop(.67,'#131a2500');
    shine.addColorStop(1,'#131a252c');
    c.fillStyle=shine;c.fillRect(x-radius,y-radius,2*radius,2*radius);
    const glossX=x-radius*.36,glossY=y-radius*.55;
    const gloss=c.createRadialGradient(glossX,glossY,0,glossX,glossY,radius*1.16);
    gloss.addColorStop(0,'rgb(228 238 250 / 0)');
    gloss.addColorStop(.32,'rgb(228 238 250 / .012)');
    gloss.addColorStop(.46,'rgb(228 238 250 / .038)');
    gloss.addColorStop(.55,'rgb(228 238 250 / .07)');
    gloss.addColorStop(.63,'rgb(228 238 250 / .025)');
    gloss.addColorStop(.77,'rgb(228 238 250 / 0)');
    gloss.addColorStop(1,'rgb(228 238 250 / 0)');
    c.fillStyle=gloss;c.fillRect(x-radius,y-radius,2*radius,2*radius);

    c.restore();

    const edge=c.createLinearGradient(x-radius,y-radius,x+radius,y+radius);
    edge.addColorStop(0,'#d0dbea9c');
    edge.addColorStop(.38,'#929fb178');
    edge.addColorStop(.7,'#1e2631b5');
    edge.addColorStop(1,'#8794a04d');
    c.beginPath();c.arc(x,y,radius-.75,0,circle);
    c.lineWidth=Math.max(.8,radius*.009);c.strokeStyle=edge;c.stroke();
    paintCenterLabel(c,x,y,radius);
}

function paintReferenceArm(c,image,left,top,factor,radius,progress,landing,scratch){
    const arm=armPose(radius,progress,landing,scratch,true);
    c.save();c.translate(left,top);c.scale(factor,factor);
    const contact=smoothStep((landing-.57)/.43);
    const lift=1-contact;
    paintArmContact(c,factor,arm.direction,contact);
    const mount=c.createLinearGradient(referencePivot.x-58,229,referencePivot.x+59,326);
    mount.addColorStop(0,'#737a80');
    mount.addColorStop(.28,'#444a51');
    mount.addColorStop(.73,'#22282f');
    mount.addColorStop(1,'#565e66');
    c.beginPath();c.arc(referencePivot.x,referencePivot.y,62,0,circle);
    c.fillStyle='#12161c';c.fill();
    c.beginPath();c.arc(referencePivot.x,referencePivot.y,58,0,circle);
    c.fillStyle=mount;c.fill();
    c.lineWidth=1.5;c.strokeStyle='#c8d2dc56';c.stroke();
    for(const ring of [55,52,49,46]){
        c.beginPath();c.arc(referencePivot.x,referencePivot.y,ring,0,circle);
        c.lineWidth=.85;c.strokeStyle='#10161c70';c.stroke();
    }
    c.beginPath();c.arc(referencePivot.x,referencePivot.y,56,-2.92,-1.05);
    c.lineWidth=1.6;c.strokeStyle='#d4dbe26e';c.stroke();

    // Artwork coordinates are relative to the cropped reference, in pixels.
    const pivot={x:181,y:132};
    const tip={x:24,y:651};
    const artworkAngle=Math.atan2(tip.y-pivot.y,tip.x-pivot.x);
    const artworkScale=referenceLength/Math.hypot(tip.x-pivot.x,tip.y-pivot.y);
    c.translate(referencePivot.x,referencePivot.y);
    // Foreshortening and lift both pivot at the bearing; the mount is already drawn.
    c.rotate(arm.direction);
    const height=-31*lift/referenceLength;
    c.transform(1-.017*lift+Math.sin(arm.direction)*height,Math.cos(arm.direction)*height,0,1,0,0);
    c.rotate(-artworkAngle);
    c.scale(artworkScale,artworkScale);
    c.drawImage(image,-pivot.x,-pivot.y);
    c.restore();
}

function coatRecord(canvas,diameter,reference){
    canvas.width=canvas.height=diameter;
    const c=canvas.getContext('2d');
    const radius=diameter/2;
    c.save();c.translate(radius,radius);
    c.beginPath();c.arc(0,0,radius-.7,0,circle);c.clip();
    if(reference){
        c.filter='saturate(0)';
        c.drawImage(reference,referenceDisc.x-referenceDisc.radius,referenceDisc.y-referenceDisc.radius,
            referenceDisc.radius*2,referenceDisc.radius*2,-radius,-radius,diameter,diameter);
        // Remove the photographed spindle from the rotating coating.
        const factor=radius/referenceDisc.radius;
        const x=(referenceSpindle.x-referenceDisc.x)*factor,y=(referenceSpindle.y-referenceDisc.y)*factor;
        const patch=referenceSpindle.radius*factor;
        c.beginPath();c.arc(x,y,patch,0,circle);c.clip();
        c.drawImage(reference,referenceSpindle.x-62,referenceSpindle.y-20,40,40,x-patch,y-patch,patch*2,patch*2);
        c.restore();
        return;
    }
    const paint=c.createLinearGradient(-radius,-radius,radius,radius);
    paint.addColorStop(0,'#22262c');
    paint.addColorStop(.45,'#151920');
    paint.addColorStop(.65,'#24292e');
    paint.addColorStop(1,'#101418');
    c.fillStyle=paint;c.fillRect(-radius,-radius,diameter,diameter);
    for(let i=0;i<72;i++){
        c.lineWidth=.6;
        c.strokeStyle=i%6===0?'#d6e1ef14':'#aebbc50b';
        c.beginPath();c.arc(0,0,radius*(.14+i*.0118),0,circle);c.stroke();
    }
    c.restore();
}

function scratchCoating(canvas,radius,duration,from,to,reference){
    if(to<=from)return;
    const c=canvas.getContext('2d');
    const span=to-from;
    const points=Math.min(10000,Math.max(1,Math.ceil(span*23)));
    const pitch=radius*scratchTravel*turnSeconds/duration;
    c.save();c.translate(radius,radius);
    c.globalCompositeOperation='destination-out';c.lineCap='round';c.lineJoin='round';
    // The first lap exposes the outer lip as it goes, up to the actual artwork edge.
    const lipEnd=Math.min(to,turnSeconds);
    if(from<lipEnd){
        const edgePoints=Math.max(1,Math.ceil((lipEnd-from)*23));
        const angles=[];
        c.beginPath();
        for(let i=0;i<=edgePoints;i++){
            const time=from+(lipEnd-from)*i/edgePoints;
            const {contactRadius,contactAngle}=armPose(radius,time/duration,1,true,reference);
            const angle=contactAngle-time/turnSeconds*circle;
            angles.push(angle);
            const inner=contactRadius+pitch*.35;
            c[i?'lineTo':'moveTo'](Math.cos(angle)*inner,Math.sin(angle)*inner);
        }
        for(let i=angles.length-1;i>=0;i--){
            const angle=angles[i];
            c.lineTo(Math.cos(angle)*(radius+1),Math.sin(angle)*(radius+1));
        }
        c.closePath();c.fill();
    }
    c.beginPath();
    for(let i=0;i<=points;i++){
        const time=from+span*i/points;
        const {contactRadius,contactAngle}=armPose(radius,time/duration,1,true,reference);
        const angle=contactAngle-time/turnSeconds*circle;
        c[i?'lineTo':'moveTo'](Math.cos(angle)*contactRadius,Math.sin(angle)*contactRadius);
    }
    c.lineWidth=Math.max(2.0,pitch*1.55);c.globalAlpha=.30;c.stroke();
    c.lineWidth=Math.max(1.25,pitch*1.12);c.globalAlpha=1;c.stroke();
    c.restore();
}

window.inPumpPictureDisc=canvas=>{
    const context=canvas.getContext('2d');
    const disc=document.createElement('canvas'),plinth=document.createElement('canvas'),coat=document.createElement('canvas');
    const reflection=document.createElement('canvas'),reflectionMask=document.createElement('canvas');
    const bloomMask=document.createElement('canvas');
    const optics=document.createElement('canvas'),frame=document.createElement('canvas');
    const plate=disc.getContext('2d');
    const texture=new Image();texture.src='turntable-metal.png';
    const base=new Image();base.src='turntable-base.png';
    const referenceArm=new Image();referenceArm.src='turntable-arm-reference.png';
    const levels=[0,0,0];
    const quiet=new Float32Array(reflectionBands.length);
    const meter=Array.from(quiet,()=>({fast:0,mean:0,pulse:0,bloom:0,recent:0}));
    const bloom={cooldown:0};
    let imageKey='',diameter=0,lastTime=0,landing=0,armTrack,armCycle,armProgress=0,phase=0,previousBeat=0,plinthReady=false,plinthTextured=false,plinthFramed=false,coatKey='',scratchedUntil=0,palette,idleFrame;
    return {
        draw(image,width,height,position,options={}){
            if(!context||!plate||!width||!height)return false;
            const {time=0,duration=0,engaged=false,running=false,track=null,cycle=0,signal=[0,0,0],rimSignal=quiet,beat=0,scratch=false,mobile=false}=options;
            const referenced=Boolean(base.complete&&base.naturalWidth&&referenceArm.complete&&referenceArm.naturalWidth);
            const side=mobile?Math.min(width,height)*.96:referenced?Math.min(width,height/.92):Math.min(width,height);
            const factor=side/referenceSize,left=(width-side)/2,top=(height-side)/2;
            const frameInset=Math.max(4,23*factor);
            const size=Math.round(referenced?referenceDisc.radius*2*factor*referenceDiscScale:side*.76);
            const radius=size/2;
            const x=referenced?left+referenceDisc.x*factor:width*.453;
            const y=referenced?top+referenceDisc.y*factor:height*.51;
            const loaded=Boolean(texture.complete&&texture.naturalWidth);
            const framed=!referenced;
            if(canvas.width!==width||canvas.height!==height||!plinthReady||loaded!==plinthTextured||framed!==plinthFramed){
                canvas.width=width;canvas.height=height;
                paintPlinth(plinth,width,height,texture,framed);
                frame.width=width;frame.height=height;
                if(referenced){
                    paintRecess(frame.getContext('2d'),width,height,frameInset);
                    prepareReflectionMask(reflectionMask,width,height,x,y,radius);
                    prepareReflectionMask(bloomMask,width,height,x,y,radius,true);
                }
                idleFrame=null;
                const pivotX=referenced?left+referencePivot.x*factor:width*.453+size*.56;
                paintNameplate(plinth.getContext('2d'),width,height,pivotX);
                plinthReady=true;plinthTextured=loaded;plinthFramed=framed;
            }
            if(diameter!==size||imageKey!==image.currentSrc){
                if(diameter!==size){
                    optics.width=optics.height=size;
                    paintDiscOptics(optics.getContext('2d'),size/2,size/2,size/2);
                }
                diameter=disc.width=disc.height=size;
                idleFrame=null;
                imageKey=image.currentSrc;
                palette=discPalette(image);
                meter.forEach(state=>{state.fast=state.mean=state.pulse=state.bloom=state.recent=0});
                bloom.cooldown=0;
                previousBeat=0;
                const radius=size/2;
                plate.save();plate.translate(radius,radius);
                plate.beginPath();plate.arc(0,0,radius-.7,0,circle);plate.clip();
                const fit=size/Math.min(image.naturalWidth,image.naturalHeight);
                const w=image.naturalWidth*fit,h=image.naturalHeight*fit;
                plate.filter='brightness(.9) saturate(.97) contrast(1.12)';
                plate.drawImage(image,-w/2,-h/2,w,h);
                plate.filter='none';
                const grooves=plate.createLinearGradient(-radius,-radius,radius,radius);
                grooves.addColorStop(0,'#ccd8ec00');
                grooves.addColorStop(.3,'#ccd8ec20');
                grooves.addColorStop(.52,'#ccd8ec04');
                grooves.addColorStop(1,'#141b2730');
                plate.lineWidth=Math.max(.45,radius*.0035);
                plate.strokeStyle=grooves;
                for(let i=0;i<27;i++){
                    plate.beginPath();plate.arc(0,0,radius*(.55+i*.016),0,circle);plate.stroke();
                }
                plate.restore();
            }
            const dt=lastTime?Math.min(.075,Math.max(0,(time-lastTime)/1000)):0;
            lastTime=time;
            for(let i=0;i<levels.length;i++){
                const timing=signal[i]>levels[i]?.065:.24;
                levels[i]+=(signal[i]-levels[i])*(1-Math.exp(-dt/timing));
            }
            updateReflections(meter,rimSignal,beat,previousBeat,dt,bloom);
            previousBeat=beat;
            if(running)phase=(phase+dt*23)%360;
            const runTime=duration>0?duration:300;
            const progress=Math.max(0,Math.min(1,position/runTime));
            if(landing===0){armTrack=track;armCycle=cycle}
            const follow=engaged&&armTrack===track&&armCycle===cycle;
            if(follow)armProgress=progress;
            landing=Math.max(0,Math.min(1,landing+dt/(follow?.72:-.72)));

            const settled=!running&&landing===(follow?1:0)&&
                levels.every(level=>level<.004)&&meter.every(band=>band.fast<.004&&band.pulse<.004&&band.bloom<.12);
            const unchanged=idleFrame&&idleFrame.position===position&&idleFrame.duration===duration&&
                idleFrame.scratch===scratch&&idleFrame.landing===landing&&idleFrame.armProgress===armProgress;
            if(settled&&unchanged)return true;
            idleFrame=settled?{position,duration,scratch,landing,armProgress}:null;
            if(scratch){
                const key=[diameter,imageKey,runTime,referenced].join('|');
                const end=progress*runTime;
                if(key!==coatKey||end<scratchedUntil){
                    coatRecord(coat,diameter,referenced?base:null);coatKey=key;scratchedUntil=0;
                }
                scratchCoating(coat,radius,runTime,scratchedUntil,end,referenced);
                scratchedUntil=end;
            }
            context.drawImage(plinth,0,0);
            paintPlatter(context,x,y,radius);
            if(referenced){
                if(meter.some(band=>band.bloom>.12)){
                    paintReferenceLight(context,reflection,bloomMask,x,y,phase,meter,palette,true);
                }
                paintReferenceLight(context,reflection,reflectionMask,x,y,phase,meter,palette);
            }else{
                paintUnderlight(context,x,y,radius,phase,levels);

            }
            context.save();context.translate(x,y);
            context.rotate((position%turnSeconds)/turnSeconds*circle);
            context.drawImage(disc,-radius,-radius);
            if(scratch)context.drawImage(coat,-radius,-radius);
            context.restore();
            context.drawImage(optics,x-radius,y-radius);
            if(referenced){
                paintReferenceArm(context,referenceArm,left,top,factor,radius,armProgress,landing,scratch);
                context.drawImage(frame,0,0);
                return true;
            }

            paintTonearm(context,x,y,radius,armProgress,landing,scratch);
            return true;
        }
    };
};
})();
