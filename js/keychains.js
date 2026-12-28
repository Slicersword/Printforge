// Dedicated personalised keychain makers.
import { registerKind } from './kernel.js';
import { h, row, numField } from './ui.js';
import { textLoops } from './textshape.js';

const n = (key, label, def, min, max, step = 0.2) => ({ key, label, type: 'num', def, min, max, step, unit: 'mm' });
const rounded = (K, w, h, r) => K.CrossSection.square([w - 2*r, h - 2*r], true).offset(r, 'Round', 2, 32);
const textRegion = (p, K) => { const cs = K.CrossSection.ofPolygons(p.loops, 'EvenOdd'); const b = cs.bounds(); const width = b.max[0]-b.min[0]; if (!(width > 0)) throw new Error('Enter a name first.'); const s = p.width / width; return cs.translate([-(b.min[0]+b.max[0])/2, -(b.min[1]+b.max[1])/2]).scale([s,s]); };

registerKind('slidingkey', {
  label: 'Sliding name slot keychain',
  params: [n('width','Name width',38,12,90,1), n('height','Body height',22,14,40,1), n('baseH','Base thickness',3,1.2,8,0.2), n('relief','Name height',1.2,0.4,4,0.2), n('wall','Slot border',2.2,1,5,0.2), n('holeD','Keyring hole',4.5,2,8,0.5)],
  build: (p,K) => {
    const text = textRegion(p,K), b = text.bounds(), tw=b.max[0]-b.min[0], th=b.max[1]-b.min[1];
    const W=Math.max(p.width+2*p.wall+10,tw+2*p.wall+10), H=Math.max(p.height,th+2*p.wall+4);
    const outer=rounded(K,W+12,H+8,Math.min(9,(H+8)/2));
    const slot=rounded(K,W,H,Math.max(1,Math.min(7,H/2-0.1)));
    const tab=K.CrossSection.circle(6.5,48).translate([W/2+6,0]);
    const ring=tab.subtract(K.CrossSection.circle(p.holeD/2,40).translate([W/2+6,0]));
    const body=outer.union(ring).subtract(slot).extrude(p.baseH);
    const inset=slot.offset(-0.7,'Round',2,24).extrude(0.35).translate([0,0,p.baseH-0.35]);
    return body.subtract(inset).add(text.extrude(p.relief).translate([0,0,p.baseH-0.01]));
  }
});

registerKind('gimbalkey', {
  label: 'Gimbal letter keychain',
  params: [n('width','Name width',48,15,100,1), n('baseH','Base thickness',3,1.2,8,0.2), n('relief','Name height',1.4,0.4,4,0.2), n('wall','Medallion rim',2.4,1,5,0.2), n('holeD','Keyring hole',4.5,2,8,0.5)],
  build: (p,K) => {
    const text=textRegion(p,K), b=text.bounds(), tw=b.max[0]-b.min[0], th=b.max[1]-b.min[1];
    const R=Math.max(11,Math.min(18,tw*0.24)), cy=th/2+R+7, W=Math.max(tw+12,2*R+2*p.wall+8), H=th+2*R+18;
    const med=K.CrossSection.circle(R+p.wall,96).translate([0,cy]);
    const loop=K.CrossSection.circle(6.5,48).translate([0,cy+R+p.wall+2]).subtract(K.CrossSection.circle(p.holeD/2,40).translate([0,cy+R+p.wall+2]));
    const plate=rounded(K,W,H,8).union(med).union(loop);
    const rim=med.subtract(K.CrossSection.circle(R,96).translate([0,cy]));
    const inner=K.CrossSection.circle(R,96).translate([0,cy]).extrude(0.45).translate([0,0,p.baseH-0.45]);
    const name=text.translate([0,-cy/2-2]).extrude(p.relief).translate([0,0,p.baseH-0.01]);
    return plate.extrude(p.baseH).subtract(inner).add(rim.extrude(0.8).translate([0,0,p.baseH-0.01])).add(name);
  }
});

function openKeychain(app, kind) {
  const isSlot=kind==='slidingkey', label=isSlot?'Sliding name slot keychain':'Gimbal letter keychain';
  const st={name:'HUNTER',font:'Arial Black, Arial, sans-serif',size:20,width:isSlot?38:48,bold:true,italic:false,baseH:3,relief:1.2,wall:2.2,holeD:4.5};
  const preview=h('p',{class:'note'},'Enter a name and choose a font. The generated part remains editable and can be exported as 3MF.');
  const name=h('input',{value:st.name,oninput:e=>st.name=e.target.value,maxLength:20});
  const font=h('select',{onchange:e=>st.font=e.target.value},...['Arial Black, Arial, sans-serif','Impact, sans-serif','Georgia, serif','Trebuchet MS, sans-serif','Courier New, monospace'].map(f=>h('option',{value:f},f)));
  const add=()=>{
    const loops=textLoops({text:st.name||'NAME',font:st.font,size:st.size,bold:st.bold,italic:st.italic,spacing:0.5,lineGap:1.15,align:'center'});
    if(!loops.length){preview.textContent='Enter a printable name.';return;}
    const params={width:st.width,loops,baseH:st.baseH,relief:st.relief,wall:st.wall,holeD:st.holeD,height:22};
    d.close();app.setMode('design');app.addShape(kind,params,{name:label+': '+st.name});
  };
  const d=app.modal(label,h('div',{class:'maker'},h('div',{},preview),h('div',{class:'maker-side'},h('p',{class:'note'},'Personalise the lettering and keychain dimensions.'),row('Name',name),row('Font',font),row('Name width (mm)',numField(st.width,v=>st.width=v,{min:12,max:100})),row('Base thickness (mm)',numField(st.baseH,v=>st.baseH=v,{min:1.2,max:8,step:0.2})),row('Raised text (mm)',numField(st.relief,v=>st.relief=v,{min:0.4,max:4,step:0.2})),row('Keyring hole (mm)',numField(st.holeD,v=>st.holeD=v,{min:2,max:8,step:0.5})))),h('div',{class:'modal-foot'},h('button',{class:'btn',onclick:()=>d.close()},'Cancel'),h('button',{class:'btn primary',onclick:add},'Add to plate')));
  d.classList.add('wide');
}

export function install(app) {
  app.library.addTab('keychains','Keychains',el=>{
    el.append(h('p',{class:'note'},'Create personalised, parametric keychains with raised lettering and integrated keyring holes. Export using the main 3MF button.'));
    el.append(h('div',{class:'gen-list'},
      h('button',{class:'gen-btn',onclick:()=>openKeychain(app,'slidingkey')},h('b',{},'Sliding name slot keychain'),h('span',{},'Recessed name channel with raised lettering.')),
      h('button',{class:'gen-btn',onclick:()=>openKeychain(app,'gimbalkey')},h('b',{},'Gimbal letter keychain'),h('span',{},'Round medallion with a raised custom name.'))));
  });
  app.addAction({label:'Sliding name slot keychain',group:'Personalised keychains',run:()=>openKeychain(app,'slidingkey')});
  app.addAction({label:'Gimbal letter keychain',group:'Personalised keychains',run:()=>openKeychain(app,'gimbalkey')});
}