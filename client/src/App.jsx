import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import { ShopProvider } from './context/ShopContext.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import PublicOnlyRoute from './components/PublicOnlyRoute.jsx';
import ShopGuard from './components/ShopGuard.jsx';

const LoginPage = lazy(() => import('./pages/LoginPage.jsx'));
const RegisterPage = lazy(() => import('./pages/RegisterPage.jsx'));
const OnboardingPage = lazy(() => import('./pages/OnboardingPage.jsx'));
const HomePage = lazy(() => import('./pages/HomePage.jsx'));
const ProductsPage = lazy(() => import('./pages/ProductsPage.jsx'));
const PurchasesPage = lazy(() => import('./pages/PurchasesPage.jsx'));
const SalesPage = lazy(() => import('./pages/SalesPage.jsx'));
const InventoryPage = lazy(() => import('./pages/InventoryPage.jsx'));
const SuppliersPage = lazy(() => import('./pages/SuppliersPage.jsx'));
const StaffPage = lazy(() => import('./pages/StaffPage.jsx'));
const AcceptInvitationPage = lazy(() => import('./pages/AcceptInvitationPage.jsx'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage.jsx'));

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ShopProvider>
          <Suspense
            fallback={
              <div role="status" className="text-center py-8">
                Loading page...
              </div>
            }
          >
            <Routes>
              <Route
                path="/login"
                element={
                  <PublicOnlyRoute>
                    <LoginPage />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/register"
                element={
                  <PublicOnlyRoute>
                    <RegisterPage />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/accept-invitation"
                element={<AcceptInvitationPage />}
              />
              <Route
                path="/reset-password"
                element={<ResetPasswordPage />}
              />
              <Route
                path="/onboarding"
                element={
                  <ProtectedRoute>
                    <OnboardingPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <ShopGuard>
                      <HomePage />
                    </ShopGuard>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/products"
                element={
                  <ProtectedRoute>
                    <ShopGuard>
                      <ProductsPage />
                    </ShopGuard>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/inventory"
                element={
                  <ProtectedRoute>
                    <ShopGuard>
                      <InventoryPage />
                    </ShopGuard>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/suppliers"
                element={
                  <ProtectedRoute>
                    <ShopGuard>
                      <SuppliersPage />
                    </ShopGuard>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/purchases"
                element={
                  <ProtectedRoute>
                    <ShopGuard>
                      <PurchasesPage />
                    </ShopGuard>
                  </ProtectedRoute>
                }
              />
              <Route
                  path="/sales"
                  element={
                    <ProtectedRoute>
                      <ShopGuard>
                        <SalesPage />
                      </ShopGuard>
                    </ProtectedRoute>
                  }
                />
              <Route
                  path="/staff"
                  element={
                    <ProtectedRoute>
                      <ShopGuard>
                        <StaffPage />
                      </ShopGuard>
                    </ProtectedRoute>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </ShopProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}