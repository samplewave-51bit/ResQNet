// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockGridCoverageResponse } from '@samplewave-51bit/dispatch-core';
import App from '../src/App';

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

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('WebSocket', MockWebSocket);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('road-safety-web UI Flows', () => {
  it('submits instant 1-tap SOS without login and shows live status', async () => {
    const fetchMock = vi.fn(async (url: string) => {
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

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /SEND EMERGENCY SOS NOW/i }));

    await waitFor(() => {
      expect(screen.getByText(/SOS Live — Status: ALERTING/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/2 ambulance\(s\) alerted/i)).toBeInTheDocument();
  });

  it('displays understaffed (< 2 AVAILABLE) grid warnings on Ops Dashboard', async () => {
    const coverage = createMockGridCoverageResponse();
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({
            accessToken: 'admin-jwt',
            refreshToken: 'admin-refresh',
            user: {
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
              role: 'ADMIN',
              name: 'Ops',
              phone: '+919900000001',
              isVerified: true,
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/grids/coverage')) {
        return new Response(JSON.stringify(coverage), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Ops Grid/i }));
    fireEvent.click(screen.getByRole('button', { name: /Open Ops Dashboard/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bengaluru H3 Grid Readiness/i)).toBeInTheDocument();
    });
    expect(screen.getAllByText(/UNDERSTAFFED/i).length).toBeGreaterThanOrEqual(1);
  });
});
