// client/src/App.tsx

import { Suspense, lazy } from 'react';
import { ConfigProvider, App as AntApp, theme, Spin } from 'antd';
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useLocation,
} from 'react-router-dom';
import MainLayout from './layouts/index';
import { canAccessRoute } from './layouts/primaryMenu';
import { LocaleProvider } from './store/LocaleContext';
import { AuthProvider, useAuth } from './store/AuthContext';
import { ThemeProvider, useTheme } from './store/ThemeContext';
import { TabProvider } from './store/TabContext';
import { TabShell } from './layouts/TabShell';

// Web 端全局滚动条：antd reset 只重置了盒模型，没有保留桌面版 App.css 的滚动条样式。
// 统一放在根组件，所有页面/弹窗/Tab 内的滚动容器都可见。
const GLOBAL_SCROLLBAR_CSS = `
  * {
    scrollbar-width: thin;
    scrollbar-color: #c1c1c1 transparent;
  }
  *::-webkit-scrollbar {
    width: 10px;
    height: 10px;
  }
  *::-webkit-scrollbar-track {
    background: transparent;
  }
  *::-webkit-scrollbar-thumb {
    background-color: #c1c1c1;
    border: 2px solid transparent;
    border-radius: 8px;
    background-clip: content-box;
  }
  *::-webkit-scrollbar-thumb:hover {
    background-color: #a8a8a8;
  }
  *::-webkit-scrollbar-corner {
    background: transparent;
  }
`;

const Login = lazy(() => import('./pages/home/Login.tsx'));
const Register = lazy(() => import('./pages/home/Register.tsx'));
const VerifyEmail = lazy(() => import('./pages/home/VerifyEmail.tsx'));
const Preferences = lazy(() => import('./pages/Preferences.tsx'));

// 全局页面加载占位
const LoadingFallback = () => (
  <div style={{ textAlign: 'center', padding: '100px 0' }}>
    <Spin size="large" />
  </div>
);

// 路由守卫：需要登录
// 未登录跳 /login 时携带当前位置（state.from），登录成功后跳回原页面
const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return <>{children}</>;
};

// 路由守卫：仅游客可访问（已登录访问 /login、/register 直接回首页）
const GuestRoute = ({ children }: { children: React.ReactNode }) => {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
};

// MainLayout 里的 catch-all：先把 /dashboard 保护起来，其余交给 TabShell
function AppRouteView() {
  const location = useLocation();
  const { user, isAuthenticated } = useAuth();
  if (!canAccessRoute(location.pathname, user, isAuthenticated)) {
    return (
      <Navigate
        to={isAuthenticated ? '/' : '/login'}
        replace
        state={{ from: location }}
      />
    );
  }
  return <TabShell />;
}

// 内部组件：使用全局主题
function AppContent() {
  const { theme: currentTheme } = useTheme();

  const antdTheme = {
    algorithm: currentTheme === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: '#ff4d4f',
      colorLink: '#ff4d4f',
      colorSuccess: '#52c41a',
      colorWarning: '#faad14',
      colorError: '#ff4d4f',
      borderRadius: 8,
      fontSize: 14,
    },
  };

  // button.autoInsertSpace：antd 默认给「两字中文按钮」中间插空格（学习 → 学 习），
  // 中文按钮不需要这个，全局关掉
  return (
    <ConfigProvider theme={antdTheme} button={{ autoInsertSpace: false }}>
      <AntApp>
        <Router>
          <AuthProvider>
            <LocaleProvider>
              <Suspense fallback={<LoadingFallback />}>
                <TabProvider>
                  <Routes>
                    {/* 独立布局页面（无 Header）：邮箱验证 */}
                    <Route path="/verify-email" element={<VerifyEmail />} />

                    {/* 其余页面统一由静态 routeRegistry 解析；菜单来自 primaryMenu */}
                    <Route element={<MainLayout />}>
                      <Route
                        path="/login"
                        element={
                          <GuestRoute>
                            <Login />
                          </GuestRoute>
                        }
                      />
                      <Route
                        path="/register"
                        element={
                          <GuestRoute>
                            <Register />
                          </GuestRoute>
                        }
                      />
                      <Route
                        path="/preferences"
                        element={
                          <ProtectedRoute>
                            <Preferences />
                          </ProtectedRoute>
                        }
                      />
                      <Route path="*" element={<AppRouteView />} />
                    </Route>
                  </Routes>
                </TabProvider>
              </Suspense>
            </LocaleProvider>
          </AuthProvider>
        </Router>
      </AntApp>
    </ConfigProvider>
  );
}

// 根组件：包裹全局主题 Provider
export default function App() {
  return (
    <>
      <style>{GLOBAL_SCROLLBAR_CSS}</style>
      <ThemeProvider>
        <AppContent />
      </ThemeProvider>
    </>
  );
}
