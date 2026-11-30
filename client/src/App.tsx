import { TourProvider } from "@/components/tour/tour-provider";
import { AgentSettingsDialog } from "@/components/agent-settings";
import { FeedbackDialog } from "@/components/feedback-dialog";
import { useEffect, useState } from "react";
import { DraftRecovery } from "@/components/draft-recovery";
import { PendingSaves } from "@/components/pending-saves";
import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { AuthProvider } from "@/hooks/use-auth";
import { ProtectedRoute } from "@/lib/protected-route";
import { AppStateProvider } from "@/contexts/app-state-context";

import HomeScreenGuidePage from "@/pages/home-screen-guide";
import NotFound from "@/pages/not-found";
import FeedbackInboxPage from "@/pages/feedback-inbox";
import Dashboard from "@/pages/dashboard";
import Project from "@/pages/project";
import Write from "@/pages/write";
import Storyboard from "@/pages/storyboard";
import Outline from "@/pages/outline";
import StoryBible from "@/pages/story-bible";
import AuthPage from "@/pages/auth-page";

function Router() {
  return (
    <Switch>
      <Route path="/help/install" component={HomeScreenGuidePage} />
      <ProtectedRoute path="/admin/feedback" component={FeedbackInboxPage} />
      <ProtectedRoute path="/" component={Dashboard} />
      <ProtectedRoute path="/project/:id" component={Project} />
      <ProtectedRoute path="/project/:id/write" component={Write} />
      <ProtectedRoute path="/project/:id/storyboard" component={Storyboard} />
      <ProtectedRoute path="/project/:id/outline" component={Outline} />
      <ProtectedRoute path="/project/:id/story-bible" component={StoryBible} />
      <Route path="/auth" component={AuthPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

function RecoverableRouter() {
  const [version, setVersion] = useState(0);
  useEffect(() => { const refresh = () => setVersion(value => value + 1); window.addEventListener("qq:draft-recovered", refresh); return () => window.removeEventListener("qq:draft-recovered", refresh); }, []);
  return <Router key={version} />;
}
function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AppStateProvider>
          <TourProvider>
          <RecoverableRouter />
          <Toaster />
          <FeedbackDialog />
          <AgentSettingsDialog />
          <PendingSaves />
          <DraftRecovery />
        </TourProvider>
        </AppStateProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
