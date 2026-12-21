// Before the first paint, so that a chosen theme never flashes. See src/ui/theme.ts. A file of its
// own, because the page may not run scripts written inside it (see _headers).
const theme = localStorage.getItem('clover:theme')
if (theme) document.documentElement.dataset.theme = theme
