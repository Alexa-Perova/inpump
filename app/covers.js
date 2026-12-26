(() => {
'use strict';
const limit = 2 * 1024 * 1024;
function frameText(bytes){
    if(bytes.length<2)return '';
    const encodings=['windows-1252','utf-16','utf-16be','utf-8'];
    const encoding=encodings[bytes[0]];
    if(!encoding)return '';
    return new TextDecoder(encoding).decode(bytes.subarray(1)).split('\0').filter(Boolean).join(' · ').trim();
}
function inspect(buffer) {
    const data=new Uint8Array(buffer);
    const view=new DataView(buffer);
    if(data.length<10||data[0]!==73||data[1]!==68||data[2]!==51||![3,4].includes(data[3])||(data[5]&128))return null;
    const sync=offset=>(data[offset]<<21)|(data[offset+1]<<14)|(data[offset+2]<<7)|data[offset+3];
    const end=Math.min(data.length,10+sync(6));
    let offset=10,fallback=null,front=null;
    if((data[5]&64)&&end>=14)offset+=data[3]===4?sync(10):4+view.getUint32(10);
    const metadata={};
    const textFrames={TIT2:'title',TPE1:'artist',TALB:'album'};
    while(offset+10<=end&&data[offset]){
        const id=String.fromCharCode(...data.subarray(offset,offset+4));
        const size=data[3]===4?sync(offset+4):view.getUint32(offset+4);
        const start=offset+10;
        if(size<=0||start+size>end)break;
        const readable=!(data[offset+9]&(data[3]===4?15:224));
        if(readable&&Object.hasOwn(textFrames,id))metadata[textFrames[id]]=frameText(data.subarray(start,start+size));
        if(id==='APIC'&&readable){
            const frame=data.subarray(start,start+size);
            const mimeEnd=frame.indexOf(0,1);
            if(mimeEnd>1&&mimeEnd+3<frame.length){
                const mime=String.fromCharCode(...frame.subarray(1,mimeEnd)).toLowerCase();
                const type=frame[mimeEnd+1];
                const step=frame[0]===1||frame[0]===2?2:1;
                let pos=mimeEnd+2;
                while(pos+step<=frame.length){
                    if(frame[pos]===0&&(step===1||frame[pos+1]===0))break;
                    pos+=step;
                }
                if(['image/jpeg','image/jpg','image/png','image/webp'].includes(mime)&&pos+step<frame.length){
                    const image=new Blob([frame.subarray(pos+step)],{type:mime==='image/jpg'?'image/jpeg':mime});
                    if(type===3)front??=image;
                    fallback??=image;
                }
            }
        }
        offset=start+size;
    }
    return {...metadata,cover:front||fallback};
}
async function read(track, signal){
    if(!track?.url||track.format!=='MP3')return null;
    if(track.file)return inspect(await track.file.slice(0,limit).arrayBuffer());
    const url=new URL(track.url,location.href);
    if(url.origin!==location.origin&&url.protocol!=='blob:')return null;
    const response=await fetch(url,{headers:{Range:'bytes=0-'+(limit-1)},signal,credentials:'omit'});
    if(!response.ok||!response.body)return null;
    const reader=response.body.getReader();
    const data=new Uint8Array(limit);
    let size=0,remaining=limit;
    try{
        while(size<remaining){
            const {done,value}=await reader.read();
            if(done)break;
            data.set(value.subarray(0,limit-size),size);
            size+=Math.min(value.length,limit-size);
            if(size>=10){
                if(data[0]!==73||data[1]!==68||data[2]!==51)return null;
                remaining=Math.min(limit,10+((data[6]<<21)|(data[7]<<14)|(data[8]<<7)|data[9]));
            }
        }
    }finally{reader.cancel().catch(()=>{})}
    return inspect(data.buffer.slice(0,size));
}
window.inPumpReadTrack=read;
window.inPumpCover=async(track,signal)=>(await read(track,signal))?.cover||null;
})();
