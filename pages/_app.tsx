import type {AppProps} from 'next/app';
import '@fontsource/instrument-sans/latin-400.css';
import '@fontsource/instrument-sans/latin-500.css';
import '@fontsource/instrument-sans/latin-600.css';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '../styles/globals.css';
export default function App({Component,pageProps}:AppProps){return <Component {...pageProps}/>}
