const bound=new WeakSet();let sequence=0;
const key=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('es-AR');
export function bindSuggestions(root){
  for(const input of root.querySelectorAll('input[list]')){
    if(bound.has(input))continue;
    const list=root.querySelector('#'+input.getAttribute('list'));if(!list)continue;
    bound.add(input);const choices=[...new Set([...list.querySelectorAll('option')].map(o=>o.value).filter(Boolean))];
    const document=input.ownerDocument,label=input.closest('label'),wrapper=document.createElement('div'),panel=document.createElement('div');
    wrapper.className='suggestion-field';panel.className='input-suggestions';panel.id='input-suggestions-'+(++sequence);panel.setAttribute('role','listbox');panel.setAttribute('aria-label','Sugerencias');panel.hidden=true;
    if(label){label.replaceWith(wrapper);wrapper.append(label,panel);}else{input.after(panel);}
    input.removeAttribute('list');input.setAttribute('autocomplete','off');input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',panel.id);input.setAttribute('aria-expanded','false');
    const close=()=>{panel.hidden=true;input.setAttribute('aria-expanded','false');};
    function render(){
      const query=key(input.value),matches=choices.filter(value=>!query||key(value).includes(query)).slice(0,6);
      panel.replaceChildren();
      for(const value of matches){const button=document.createElement('button');button.type='button';button.textContent=value;button.setAttribute('role','option');button.setAttribute('aria-selected','false');
        button.addEventListener('pointerdown',e=>e.preventDefault());
        button.addEventListener('click',e=>{e.preventDefault();input.value=value;input.dispatchEvent(new document.defaultView.Event('input',{bubbles:true}));input.dispatchEvent(new document.defaultView.Event('change',{bubbles:true}));input.focus();close();});
        button.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();input.focus();close();}if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const buttons=[...panel.querySelectorAll('button')],index=buttons.indexOf(button);buttons[(index+(e.key==='ArrowDown'?1:buttons.length-1))%buttons.length].focus();}});
        panel.append(button);
      }
      panel.hidden=!matches.length;input.setAttribute('aria-expanded',String(matches.length>0));
    }
    input.addEventListener('input',render);input.addEventListener('focus',render);
    input.addEventListener('keydown',e=>{if(e.key==='Escape')close();if(e.key==='ArrowDown'){render();const first=panel.querySelector('button');if(first){e.preventDefault();first.focus();}}});
    (label?wrapper:input.parentElement).addEventListener('focusout',e=>{if(!panel.contains(e.relatedTarget)&&e.relatedTarget!==input)close();});
  }
}
