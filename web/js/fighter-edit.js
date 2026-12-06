// 编辑单个 AI 选手（名字、颜色、性格、接入 + 模型、温度）。新赛季页和赛季调整共用。
import { h, modal } from './ui.js';
import { modelInput, providerSelect } from './llm-ui.js';

export function randomColor() {
  const hue = Math.floor(Math.random() * 360);
  const c = document.createElement('canvas').getContext('2d');
  c.fillStyle = `hsl(${hue}, 85%, 62%)`;
  return c.fillStyle;
}

// opts.title：弹窗标题
export function editFighter(f, done, opts = {}) {
  modal((box, close) => {
    const name = h('input', { type: 'text', value: f.name, maxlength: 12 });
    const color = h('input', { type: 'color', value: f.color, style: 'height:38px;padding:2px;width:80px' });
    const temp = h('input', { type: 'range', min: 0, max: 1.4, step: 0.1, value: f.temperature });
    const tOut = h('output', {}, f.temperature);
    temp.oninput = () => (tOut.textContent = temp.value);
    const persona = h('textarea', { rows: 4, placeholder: '描述这位选手的风格，比如：喜欢偷袭，擅长绕后……' }, f.persona);
    const pid = { v: f.llm?.provider || 'default' };
    const mi = modelInput(() => pid.v, f.llm?.model || '');
    const psel = providerSelect(pid.v, (v) => { pid.v = v; mi.input.value = ''; mi.refresh(); });
    box.append(h('h3', {}, opts.title || '编辑选手'), h('div', { class: 'desc' }, '性格描述会写进给大模型的系统提示里，决定它写代码的风格；模型决定由谁来写。'),
      h('div', { class: 'stack' },
        h('div', { class: 'row' }, h('label', { class: 'field grow' }, '名字', name), h('label', { class: 'field' }, '颜色', color)),
        h('label', { class: 'field' }, '性格与风格', persona),
        h('div', { class: 'row', style: 'gap:10px;align-items:flex-start' }, h('label', { class: 'field' }, '接入', psel), h('label', { class: 'field grow' }, '模型', mi.input, mi.dl, mi.hint)),
        h('label', { class: 'field' }, '创造力（temperature）', h('div', { class: 'slider-row' }, temp, tOut))),
      h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, '取消'), h('button', { class: 'btn primary', onclick: () => {
        f.name = name.value.trim() || f.name; f.color = color.value; f.temperature = Number(temp.value); f.persona = persona.value.trim();
        f.llm = { provider: pid.v, model: mi.input.value.trim() };
        close(); done();
      } }, '确定')));
  });
}
