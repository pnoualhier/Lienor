import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorPage } from '../pages/ErrorPage.tsx';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Une erreur d’affichage inattendue est survenue.',
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    // Only log structural message in development, never sensitive tokens.
    if (import.meta.env.DEV) {
      console.error('[Lienor ErrorBoundary]', error.message, errorInfo.componentStack);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: null });
    window.location.assign('/');
  };

  render() {
    if (this.state.hasError) {
      return (
        <ErrorPage
          code="ERREUR_INTERFACE"
          title="Une erreur inattendue s’est produite"
          description={
            this.state.errorMessage ??
            'L’interface a rencontré un problème technique. Vous pouvez revenir à l’accueil.'
          }
          onRetry={this.handleReset}
        />
      );
    }
    return this.props.children;
  }
}
