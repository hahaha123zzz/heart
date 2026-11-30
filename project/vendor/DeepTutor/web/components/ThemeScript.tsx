/** Apply the saved appearance before the first paint, including system changes. */
export default function ThemeScript() {
  return (
    <script
      dangerouslySetInnerHTML={{ __html: `
        (() => {
          const media = window.matchMedia('(prefers-color-scheme: dark)');
          const apply = () => {
            let theme = 'snow';
            try {
              theme = localStorage.getItem('zhixue-theme-mode') === 'system'
                ? (media.matches ? 'dark' : 'snow')
                : (localStorage.getItem('deeptutor-theme') || 'snow');
            } catch {}
            document.documentElement.classList.remove('dark', 'theme-glass', 'theme-snow');
            document.documentElement.classList.add(theme === 'dark' ? 'dark' : theme === 'glass' ? 'theme-glass' : 'theme-snow');
          };
          apply();
          try { document.documentElement.dataset.accent = ['blue','green','purple','orange','pink'].includes(localStorage.getItem('yijing:accent')) ? localStorage.getItem('yijing:accent') : 'blue'; } catch { document.documentElement.dataset.accent = 'blue'; }
          media.addEventListener('change', () => {
            try { if (localStorage.getItem('zhixue-theme-mode') === 'system') apply(); } catch {}
          });
        })();
      ` }}
      suppressHydrationWarning
    />
  );
}
