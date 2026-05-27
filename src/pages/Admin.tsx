import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ArrowLeft, Database, FileText, Clock, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface PageRecord {
  id: string;
  url: string;
  title: string | null;
  crawled_at: string;
}

interface Stats {
  totalPages: number;
  totalChunks: number;
  lastCrawledAt: string | null;
  recentPages: PageRecord[];
}

const Admin = () => {
  const [stats, setStats] = useState<Stats>({
    totalPages: 0,
    totalChunks: 0,
    lastCrawledAt: null,
    recentPages: [],
  });
  const [isLoading, setIsLoading] = useState(true);

  const fetchStats = async () => {
    setIsLoading(true);
    try {
      // Get total pages count
      const { count: pagesCount } = await supabase
        .from("pages")
        .select("*", { count: "exact", head: true });

      // Get total chunks count
      const { count: chunksCount } = await supabase
        .from("chunks")
        .select("*", { count: "exact", head: true });

      // Get most recent crawled_at
      const { data: recentPage } = await supabase
        .from("pages")
        .select("crawled_at")
        .order("crawled_at", { ascending: false })
        .limit(1)
        .single();

      // Get 10 most recently crawled pages
      const { data: recentPages } = await supabase
        .from("pages")
        .select("id, url, title, crawled_at")
        .order("crawled_at", { ascending: false })
        .limit(10);

      setStats({
        totalPages: pagesCount || 0,
        totalChunks: chunksCount || 0,
        lastCrawledAt: recentPage?.crawled_at || null,
        recentPages: recentPages || [],
      });
    } catch (error) {
      console.error("Error fetching stats:", error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  const formatDate = (dateString: string | null) => {
    if (!dateString) return "Never";
    return new Date(dateString).toLocaleString();
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b border-border px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <a href="/">
              <Button variant="ghost" size="sm">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Chat
              </Button>
            </a>
            <h1 className="text-xl font-semibold text-foreground">
              Ingestion Status
            </h1>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchStats}
            disabled={isLoading}
          >
            <RefreshCw
              className={`h-4 w-4 mr-2 ${isLoading ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8">
        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Total Pages
              </CardTitle>
              <Database className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">{stats.totalPages}</div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Total Chunks
              </CardTitle>
              <FileText className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">{stats.totalChunks}</div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Last Crawled
              </CardTitle>
              <Clock className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-lg font-medium">
                {formatDate(stats.lastCrawledAt)}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Recent Pages Table */}
        <Card>
          <CardHeader>
            <CardTitle>Recently Crawled Pages</CardTitle>
          </CardHeader>
          <CardContent>
            {stats.recentPages.length === 0 ? (
              <p className="text-muted-foreground text-center py-8">
                No pages have been crawled yet.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>URL</TableHead>
                    <TableHead>Crawled At</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stats.recentPages.map((page) => (
                    <TableRow key={page.id}>
                      <TableCell className="font-medium">
                        {page.title || "Untitled"}
                      </TableCell>
                      <TableCell>
                        <a
                          href={page.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary hover:underline max-w-xs truncate block"
                        >
                          {page.url}
                        </a>
                      </TableCell>
                      <TableCell>{formatDate(page.crawled_at)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
};

export default Admin;
