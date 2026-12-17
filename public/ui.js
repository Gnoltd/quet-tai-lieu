export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in el && k !== 'list') el[k] = v;
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

export const button = (label, onclick, cls = '', props = {}) => h('button', { type: 'button', className: cls, onclick, ...props }, label);

let toastTimer;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  // Dialog nằm ở lớp trên cùng, thông báo phải nằm trong đó mới nhìn thấy được.
  (document.querySelector('dialog[open]') ?? document.body).append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.textContent = ''), 6000);
}

// Khoá màn hình trong lúc làm việc nặng, báo lỗi nếu hỏng. Trả undefined khi lỗi.
export async function busy(label, fn) {
  const el = document.getElementById('busy');
  const show = (text) => (el.firstElementChild.textContent = text);
  show(label);
  el.oncancel = (e) => e.preventDefault(); // phím Esc không được mở khoá giữa chừng
  if (!el.open) el.showModal();
  try {
    return await fn(show);
  } catch (e) {
    console.error(e);
    el.close();
    toast(e.name === 'QuotaExceededError' ? 'Bộ nhớ trình duyệt đã đầy. Hãy tải về rồi xoá bớt tài liệu cũ.' : e.message || String(e));
  } finally {
    el.close();
  }
}

export function dialog(title, ...body) {
  const close = button('Đóng', () => el.close(), 'quiet');
  const heading = h('h2', { id: 'dlg-title' }, title);
  const el = h('dialog', { 'aria-labelledby': 'dlg-title' }, h('header', {}, heading, close), ...body);
  el.addEventListener('close', () => {
    document.body.append(document.getElementById('toast'));
    el.remove();
  });
  document.body.append(el);
  el.showModal();
  return el;
}
