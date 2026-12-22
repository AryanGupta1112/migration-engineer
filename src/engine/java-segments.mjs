// Keep nested classes and method bodies intact. Each request receives the
// original imports and class declaration, never a fragment of a Java statement.
function structure(parse,lang,text){
  const root=parse(lang,text).root();
  const classes=root.children().filter(n=>n.kind()==='class_declaration');
  const body=classes[0]?.children().find(n=>n.kind()==='class_body');
  if(!body||classes.length!==1||root.find({rule:{kind:'ERROR'}}))
    throw Error('Segmented migration needs one complete class per file');
  return {root,body,name:classes[0].field('name')?.text()||
    classes[0].children().find(n=>n.kind()==='type_identifier')?.text()};
}

export function segmentJava(parse,source,limit=12000){
  const {body,name,root}=structure(parse,'java',source);
  if(root.children().some(n=>n.isNamed()&&!['package_declaration','import_declaration',
    'class_declaration','line_comment','block_comment'].includes(n.kind())))
    throw Error('Move additional top-level declarations to separate files');
  const prefix=source.slice(0,body.range().start.index+1);
  const groups=[];
  let part='';
  for(const member of body.children().filter(n=>n.isNamed())){
    const next='\n'+member.text();
    if(part&&Buffer.byteLength(part+next)>limit){
      groups.push(part);
      part='';
    }
    part+=next;
  }
  if(part)groups.push(part);
  const parts=groups.map(group=>prefix+group+'\n}');
  if(!parts.length||parts.length>64||parts.some(p=>Buffer.byteLength(p)>48000))
    throw Error('Class exceeds segment budget or contains an oversized member');
  return {name,parts};
}

export async function translateSegments(parse,source,translate){
  const {name,parts}=segmentJava(parse,source);
  const imports=new Set(),members=[],statics=[];
  let header;
  for(const [index,part] of parts.entries()){
    const text=await translate(part,index,parts.length);
    const {name:actual,body,root}=structure(parse,'kotlin',text);
    const declaration=body.parent();
    const signature=text.slice(declaration.range().start.index,body.range().start.index).trim();
    if(actual!==name||header&&signature.replace(/\s/g,'')!==header.replace(/\s/g,''))
      throw Error('Inconsistent class declaration in segment '+(index+1));
    const original=structure(parse,'java',part).body;
    const functions=body.findAll({rule:{kind:'function_declaration'}})
      .map(fn=>fn.children().find(n=>n.kind()==='simple_identifier')?.text().replaceAll('`',''));
    for(const method of original.children().filter(n=>n.kind()==='method_declaration')){
      const key=method.field('name').text();
      const position=functions.indexOf(key);
      if(position<0)throw Error('Segment '+(index+1)+' omitted method '+key);
      functions.splice(position,1);
    }
    header=signature;
    for(const item of root.findAll({rule:{kind:'import_header'}}))imports.add(item.text());
    for(const item of body.children().filter(n=>n.isNamed())){
      if(item.kind()!=='companion_object')members.push(item.text());
      else {
        const block=item.children().find(n=>n.kind()==='class_body');
        if(!block)throw Error('Missing companion body');
        statics.push(block.text().slice(1,-1));
      }
    }
  }
  const pkg=source.match(/^[\t ]*package[\t ]+([\w.]+)[\t ]*$/m)?.[1];
  if(statics.length)members.push('companion object {\n'+statics.join('\n')+'\n}');
  return [source.match(/^\s*(?:(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)+/)?.[0]||'',
    pkg?'package '+pkg:'',...imports,header+' {',...members,'}',''].join('\n');
}
