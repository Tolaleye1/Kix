declare module 'react-google-recaptcha-enterprise' {
  import { Component } from 'react';
  export default class ReCAPTCHA extends Component<{
    sitekey: string;
    size?: 'normal' | 'compact' | 'invisible';
    onChange?: (token: string | null) => void;
    onExpired?: () => void;
    onErrored?: () => void;
    asyncScriptOnLoad?: () => void;
  }> { reset(): void; executeAsync(): Promise<string>; }
}
