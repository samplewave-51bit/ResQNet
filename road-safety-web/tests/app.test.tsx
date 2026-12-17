// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockGridCoverageResponse } from '@samplewave-51bit/dispatch-core';
import { AppRoutes } from '../src/App';
import { AuthProvider } from '../src/lib/auth-context';
import { ThemeProvider } from '../src/lib/theme-context';

vi.mock('../src/components/MapView', () => ({
  MapView: () => <div data-testid="mock-map">Map</div>,
}));

class MockWebSocket {
  static OPEN = 1;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  send = vi.fn();
  close = vi.fn();
  constructor() {
    setTimeout(() => this.onopen?.(), 0);
  }
}

function renderWithRoute(initialRoute = '/') {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={[initialRoute]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal('WebSocket', MockWebSocket);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('road-safety-web RBAC, Landing, SOS & Ops', () => {
  it('renders the light-mode landing page first', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ monitoredGrids: 5, availableResponders: 4, totalResponders: 4 }),
          { status: 200 },
        ),
      ),
    );

    renderWithRoute('/');
    expect(
      screen.getByText(/Saving crash victims in the/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Live City Dispatch/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Sign In \/ Google Login/i })).toBeInTheDocument();

    // Theme toggle switches to dark mode
    fireEvent.click(screen.getByRole('button', { name: /Switch to dark mode/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('blocks direct URL navigation to unauthorized role portals (RBAC)', () => {
    sessionStorage.setItem(
      'resqnet_tab_session',
      JSON.stringify({
        token: 'citizen-jwt',
        user: {
          id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
          role: 'BYSTANDER',
          name: 'Aarav',
          phone: '+919900000301',
          isVerified: true,
        },
      }),
    );

    renderWithRoute('/ambulance');
    expect(screen.getByText(/Access Restricted \(RBAC\)/i)).toBeInTheDocument();
  });

  it('allows Citizen to sign in and send 1-tap SOS', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({
            accessToken: 'citizen-jwt',
            refreshToken: 'citizen-refresh',
            user: {
              id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
              role: 'BYSTANDER',
              name: 'Aarav',
              phone: '+919900000301',
              isVerified: true,
              needsRoleSelection: false,
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/incidents')) {
        return new Response(
          JSON.stringify({
            incidentId: '11111111-1111-4111-8111-111111111101',
            status: 'ALERTING',
            gridId: '8861892513fffff',
            bystanderToken: 'mock-bystander-jwt',
            reportedAt: new Date().toISOString(),
            alertedAmbulanceCount: 2,
            alertedProfessionalCount: 1,
          }),
          { status: 201 },
        );
      }
      return new Response(
        JSON.stringify({
          id: '11111111-1111-4111-8111-111111111101',
          status: 'ALERTING',
          gridId: '8861892513fffff',
          location: { latitude: 12.9176, longitude: 77.6238 },
          severityEstimate: 'HIGH',
          optionalDetails: null,
          bystanderContact: { phone: '+919876543210' },
          assignedResponders: [],
          media: [],
          version: 1,
          reportedAt: new Date().toISOString(),
          dispatchedAt: null,
          arrivedAt: null,
          resolvedAt: null,
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithRoute('/login');
    const usernameInput = screen.getByPlaceholderText(/citizen, ambulance1, doctor/i);
    const passwordInput = screen.getByPlaceholderText(/Enter your password/i);
    fireEvent.change(usernameInput, { target: { value: 'citizen' } });
    fireEvent.change(passwordInput, { target: { value: 'Citizen@2026!' } });
    fireEvent.click(screen.getByRole('button', { name: /Show password/i }));
    expect(passwordInput).toHaveAttribute('type', 'text');

    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /SEND EMERGENCY SOS NOW/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /SEND EMERGENCY SOS NOW/i }));

    await waitFor(() => {
      expect(screen.getByText(/SOS Live — Status: ALERTING/i)).toBeInTheDocument();
    });
  });

  it('shows understaffed (< 2 AVAILABLE) grids on Ops Admin portal', async () => {
    const coverage = createMockGridCoverageResponse();
    sessionStorage.setItem(
      'resqnet_tab_session',
      JSON.stringify({
        token: 'admin-jwt',
        user: {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          role: 'ADMIN',
          name: 'Ops',
          phone: '+919900000001',
          isVerified: true,
        },
      }),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(coverage), { status: 200 })),
    );

    renderWithRoute('/ops');
    await waitFor(() => {
      expect(screen.getByText(/Operations Grid Readiness/i)).toBeInTheDocument();
    });
    expect(screen.getAllByText(/UNDERSTAFFED/i).length).toBeGreaterThanOrEqual(1);
  });

  it('prompts missing password requirements during registration', async () => {
    renderWithRoute('/register');
    fireEvent.change(screen.getByPlaceholderText(/aarav_citizen/i), {
      target: { value: 'test_user_1' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Aarav Sharma/i), {
      target: { value: 'Test User' },
    });
    fireEvent.change(screen.getByPlaceholderText(/\+919876543210/i), {
      target: { value: '+919876543219' },
    });
    fireEvent.change(screen.getByPlaceholderText(/8\+ chars, letters, numbers/i), {
      target: { value: 'onlyletters' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Password is missing/i);
    });
  });

  it('renders Google OAuth Continue with Google on /register and handles idToken', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/v1/auth/google')) {
        return new Response(
          JSON.stringify({
            accessToken: 'google-jwt',
            refreshToken: 'google-refresh',
            user: {
              id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
              username: 'priya.nair',
              role: 'BYSTANDER',
              name: 'Priya Nair',
              phone: '+919012345678',
              email: 'priya.nair@gmail.com',
              isVerified: true,
              needsRoleSelection: true,
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    let capturedCallback: ((res: { credential?: string }) => void) | undefined;
    window.google = {
      accounts: {
        id: {
          initialize: (cfg) => {
            capturedCallback = cfg.callback;
          },
          renderButton: () => {},
        },
      },
    };

    renderWithRoute('/register');
    expect(screen.getByLabelText(/Continue with Google/i)).toBeInTheDocument();

    if (capturedCallback) {
      capturedCallback({ credential: 'mock-google-id-token' });
      await waitFor(() => {
        expect(screen.getByText(/What would you like to register as\?/i)).toBeInTheDocument();
      });
    }
  });

  it('opens ResQBot assistant and answers ResQNet-scoped questions', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/v1/assistant/chat')) {
        return new Response(
          JSON.stringify({
            reply: 'ResQNet uses H3 resolution-8 hexagonal grids.',
            inScope: true,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ monitoredGrids: 5, availableResponders: 4, totalResponders: 4 }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithRoute('/');
    fireEvent.click(screen.getByRole('button', { name: /Open ResQBot assistant/i }));
    expect(screen.getByRole('dialog', { name: /ResQBot Assistant/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /What does Wave 0 mean\?/i }));
    await waitFor(() => {
      expect(screen.getByText(/H3 resolution-8 hexagonal grids/i)).toBeInTheDocument();
    });
  });

  it('switches IsometricHeroCanvas scenario tabs and updates floating status card', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ monitoredGrids: 5, availableResponders: 4, totalResponders: 4 }),
          { status: 200 },
        ),
      ),
    );

    renderWithRoute('/');

    const sosTab = screen.getByRole('tab', { name: /Instant SOS/i });
    expect(sosTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/Zero-Install SOS/i)).toBeInTheDocument();

    const dispatchTab = screen.getByRole('tab', { name: /Dispatch/i });
    fireEvent.click(dispatchTab);
    expect(dispatchTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/Unit KA-01-EM-1081/i)).toBeInTheDocument();

    const trackingTab = screen.getByRole('tab', { name: /Live Tracking/i });
    fireEvent.click(trackingTab);
    expect(trackingTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/WebSocket GPS/i)).toBeInTheDocument();
  });
});
