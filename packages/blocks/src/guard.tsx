import { Component, type ReactNode } from 'react';

interface Props {
  /** Ce qui, en changeant, justifie un nouvel essai. */
  watch: unknown[];
  fallback: ReactNode;
  children: ReactNode;
}

/** Contient une erreur d'affichage dans le navigateur, pour que le reste de l'écran survive. Sans effet au rendu serveur. */
export class Guard extends Component<Props, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(previous: Props) {
    if (this.state.failed && this.props.watch.some((v, i) => v !== previous.watch[i])) this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
