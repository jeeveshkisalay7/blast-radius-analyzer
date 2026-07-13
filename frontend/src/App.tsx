import { useState, useEffect } from 'react';
import { 
  Server, 
  Globe, 
  Activity, 
  Network, 
  PlusCircle, 
  AlertTriangle, 
  RefreshCw, 
  Cpu
} from 'lucide-react';
import ReactFlow, { 
  Background, 
  Controls, 
  MarkerType,
  useNodesState,
  useEdgesState
} from 'reactflow';
import 'reactflow/dist/style.css';

interface Service {
  id: number;
  name: string;
  repoUrl: string | null;
  createdAt: string;
}

interface Dependency {
  id: number;
  callerId: number;
  calleeId: number;
  detectedVia: string; // 'manual' or 'auto'
}

interface AffectedService {
  id: number;
  name: string;
  distance: number;
}

interface BlastRadiusResponse {
  serviceId: number;
  serviceName: string;
  affectedServices: AffectedService[];
}

interface DeployOrderService {
  id: number;
  name: string;
  repoUrl: string | null;
}

// Simple Layered Layout to prevent node overlap
const getLayoutedElements = (nodes: any[], edges: any[]) => {
  const adj: { [key: number]: number[] } = {};
  const inDegree: { [key: number]: number } = {};
  
  nodes.forEach(n => {
    const idNum = Number(n.id);
    adj[idNum] = [];
    inDegree[idNum] = 0;
  });

  edges.forEach(e => {
    const source = Number(e.source);
    const target = Number(e.target);
    if (adj[source]) {
      adj[source].push(target);
    }
    if (inDegree[target] !== undefined) {
      inDegree[target]++;
    }
  });

  // Calculate layers via simple topological BFS ordering
  const layers: { [key: number]: number } = {};
  const queue: number[] = [];

  nodes.forEach(n => {
    const idNum = Number(n.id);
    if (inDegree[idNum] === 0) {
      layers[idNum] = 0;
      queue.push(idNum);
    }
  });

  while (queue.length > 0) {
    const u = queue.shift()!;
    const currentLayer = layers[u] || 0;
    
    const neighbors = adj[u] || [];
    neighbors.forEach(v => {
      const nextLayer = Math.max(layers[v] || 0, currentLayer + 1);
      layers[v] = nextLayer;
      queue.push(v);
    });
  }

  // Group nodes by layer
  const nodesByLayer: { [key: number]: any[] } = {};
  nodes.forEach(n => {
    const idNum = Number(n.id);
    const layer = layers[idNum] !== undefined ? layers[idNum] : 0;
    if (!nodesByLayer[layer]) {
      nodesByLayer[layer] = [];
    }
    nodesByLayer[layer].push(n);
  });

  // Assign coordinate positions
  const layoutedNodes = nodes.map(n => {
    const idNum = Number(n.id);
    const layer = layers[idNum] !== undefined ? layers[idNum] : 0;
    const nodesInLayer = nodesByLayer[layer] || [];
    const index = nodesInLayer.findIndex(item => item.id === n.id);
    
    const x = 50 + layer * 240;
    const totalHeight = (nodesInLayer.length - 1) * 110;
    const y = 80 + index * 115 - (totalHeight / 2) + 120;
    
    return {
      ...n,
      position: { x, y }
    };
  });

  return { nodes: layoutedNodes, edges };
};

function App() {
  // Data State
  const [services, setServices] = useState<Service[]>([]);
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const [backendStatus, setBackendStatus] = useState<{ status: string; database: string } | null>(null);
  
  // React Flow States
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  // Simulation State
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [blastRadiusResult, setBlastRadiusResult] = useState<BlastRadiusResponse | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);

  // Deploy Order State
  const [deployOrderResult, setDeployOrderResult] = useState<DeployOrderService[] | null>(null);
  const [cycleError, setCycleError] = useState<{ message: string; cycle: string[] } | null>(null);
  const [isFetchingDeployOrder, setIsFetchingDeployOrder] = useState(false);

  // New Service Form
  const [serviceName, setServiceName] = useState('');
  const [serviceRepo, setServiceRepo] = useState('');

  // New Dependency Form
  const [depCaller, setDepCaller] = useState<string>('');
  const [depCallee, setDepCallee] = useState<string>('');
  const [depDetectedVia, setDepDetectedVia] = useState('manual');

  // Loading States
  const [isLoading, setIsLoading] = useState(true);
  const [isAnalyzingRepo, setIsAnalyzingRepo] = useState(false);
  const [repoUrlInput, setRepoUrlInput] = useState('');
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  // Fetch Data
  const fetchData = async () => {
    try {
      setIsLoading(true);
      
      const statusRes = await fetch('/api/status');
      const statusData = await statusRes.json();
      setBackendStatus(statusData);

      const compRes = await fetch('/api/components');
      const compData = await compRes.json();
      setServices(compData);

      const depRes = await fetch('/api/dependencies');
      const depData = await depRes.json();
      setDependencies(depData);
    } catch (error) {
      console.error("Error loading data from API:", error);
      setMessage({ text: "Failed to connect to API server. Operating in local fallback/offline simulation mode.", isError: false });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Update Nodes/Edges on Data/Simulation Changes
  useEffect(() => {
    const affectedIds = new Set<string>();
    const targetIdStr = selectedServiceId?.toString();
    
    if (blastRadiusResult) {
      blastRadiusResult.affectedServices.forEach(s => {
        affectedIds.add(s.id.toString());
      });
    }

    const hasSelection = selectedServiceId !== null;

    const rawNodes = services.map(s => {
      const isTarget = targetIdStr === s.id.toString();
      const isAffected = affectedIds.has(s.id.toString());
      
      let border = '1px solid rgb(79, 70, 229)'; // indigo-600
      let bg = '#0f172a'; // slate-900
      let shadow = '';
      let opacity = '1.0';

      if (hasSelection) {
        if (isTarget) {
          border = '2.5px solid rgb(239, 68, 68)'; // red-500
          bg = 'rgba(239, 68, 68, 0.18)';
          shadow = '0 0 20px rgba(239, 68, 68, 0.35)';
        } else if (isAffected) {
          border = '1.5px solid rgb(239, 68, 68)'; // red-500
          bg = 'rgba(239, 68, 68, 0.1)';
          shadow = '0 0 15px rgba(239, 68, 68, 0.2)';
        } else {
          opacity = '0.35';
          border = '1px solid rgb(51, 65, 85)'; // slate-700
          bg = '#090d16';
        }
      }

      return {
        id: s.id.toString(),
        data: { label: s.name },
        position: { x: 0, y: 0 },
        style: {
          background: bg,
          color: '#f1f5f9',
          border: border,
          borderRadius: '12px',
          padding: '12px 14px',
          fontSize: '12px',
          fontWeight: '600',
          width: 170,
          textAlign: 'center',
          opacity: opacity,
          boxShadow: shadow || '0 4px 6px -1px rgb(0 0 0 / 0.3)',
          transition: 'all 0.3s ease'
        }
      };
    });

    const rawEdges = dependencies.map(d => {
      const callerStr = d.callerId.toString();
      const calleeStr = d.calleeId.toString();
      
      const isPropagationEdge = blastRadiusResult && 
        (calleeStr === targetIdStr || affectedIds.has(calleeStr)) && 
        affectedIds.has(callerStr);

      let stroke = d.detectedVia === 'auto' ? '#818cf8' : '#4f46e5';
      let strokeWidth = 1.5;
      let animated = d.detectedVia === 'auto';
      let opacity = '1.0';

      if (hasSelection) {
        if (isPropagationEdge) {
          stroke = 'rgb(239, 68, 68)'; // red-500
          strokeWidth = 3;
          animated = true;
        } else {
          opacity = '0.2';
          stroke = 'rgb(51, 65, 85)'; // slate-700
        }
      }

      return {
        id: `e-${d.id}`,
        source: callerStr,
        target: calleeStr,
        animated,
        style: { stroke, strokeWidth, opacity },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 16,
          height: 16
        }
      };
    });

    const layouted = getLayoutedElements(rawNodes, rawEdges);
    setNodes(layouted.nodes);
    setEdges(layouted.edges);
  }, [services, dependencies, selectedServiceId, blastRadiusResult]);

  // Run Simulation (Calls the blast-radius API endpoint)
  const runSimulation = async (serviceId: number) => {
    setIsSimulating(true);
    setDeployOrderResult(null);
    setCycleError(null);
    try {
      const res = await fetch(`/api/blast-radius/${serviceId}`);
      const data = await res.json();
      if (res.ok) {
        setBlastRadiusResult(data);
      } else {
        setMessage({ text: data.error || "Simulation failed", isError: true });
      }
    } catch (err) {
      console.error("Simulation request failed", err);
      setMessage({ text: "API simulation error. Failed to analyze graph.", isError: true });
    } finally {
      setIsSimulating(false);
    }
  };

  // Fetch Safe Deploy Order
  const handleFetchDeployOrder = async () => {
    setIsFetchingDeployOrder(true);
    setDeployOrderResult(null);
    setCycleError(null);
    setSelectedServiceId(null);
    setBlastRadiusResult(null);
    setMessage(null);

    try {
      const res = await fetch('/api/deploy-order');
      const data = await res.json();
      if (res.ok) {
        setDeployOrderResult(data.deployOrder);
      } else {
        setCycleError({
          message: data.error || "Dependency cycle detected.",
          cycle: data.cycle || []
        });
      }
    } catch (err) {
      console.error(err);
      setMessage({ text: "Connection error fetching deployment order", isError: true });
    } finally {
      setIsFetchingDeployOrder(false);
    }
  };

  // Node Click handler
  const onNodeClick = (_event: React.MouseEvent, node: any) => {
    const serviceId = Number(node.id);
    setSelectedServiceId(serviceId);
    runSimulation(serviceId);
  };

  // Handle Repository Analysis
  const handleAnalyzeRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoUrlInput) return;

    setIsAnalyzingRepo(true);
    setMessage(null);
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoUrl: repoUrlInput })
      });
      const data = await res.json();
      if (res.ok) {
        setMessage({
          text: `Analysis complete! Detected ${data.services.length} services and ${data.dependenciesDetected.length} dependency paths. Database updated!`,
          isError: false
        });
        setRepoUrlInput('');
        fetchData();
      } else {
        setMessage({ text: data.error || "Failed to analyze repository", isError: true });
      }
    } catch (err) {
      console.error(err);
      setMessage({ text: "Connection error during repository analysis", isError: true });
    } finally {
      setIsAnalyzingRepo(false);
    }
  };

  // Handle Add Service
  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serviceName) return;

    try {
      const res = await fetch('/api/services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: serviceName,
          repoUrl: serviceRepo || null
        })
      });
      const data = await res.json();
      if (res.ok) {
        setMessage({ text: `Service "${data.name}" registered successfully!`, isError: false });
        setServiceName('');
        setServiceRepo('');
        fetchData();
      } else {
        setMessage({ text: data.error || "Failed to add service", isError: true });
      }
    } catch (err) {
      console.error(err);
      setMessage({ text: "Network error adding service", isError: true });
    }
  };

  // Handle Add Dependency
  const handleAddDependency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depCaller || !depCallee) return;

    try {
      const res = await fetch('/api/dependencies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceId: Number(depCaller),
          targetId: Number(depCallee),
          detectedVia: depDetectedVia
        })
      });
      const data = await res.json();
      if (res.ok) {
        setMessage({ text: "Dependency connection registered!", isError: false });
        setDepCaller('');
        setDepCallee('');
        fetchData();
      } else {
        setMessage({ text: data.error || "Failed to register dependency", isError: true });
      }
    } catch (err) {
      console.error(err);
      setMessage({ text: "Network error creating dependency", isError: true });
    }
  };

  const handleResetSimulation = () => {
    setSelectedServiceId(null);
    setBlastRadiusResult(null);
  };

  const handleResetAllSidebars = () => {
    handleResetSimulation();
    setDeployOrderResult(null);
    setCycleError(null);
  };

  return (
    <div className="min-h-screen bg-[#070913] bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(99,102,241,0.15),rgba(255,255,255,0))] text-slate-100 p-4 md:p-8 font-sans">
      
      {/* Header */}
      <header className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between border-b border-slate-800/80 pb-6 mb-8 gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-brand-600/10 rounded-xl border border-brand-500/20 text-brand-500 shadow-[0_0_20px_rgba(99,102,241,0.15)]">
              <Network className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-200 via-indigo-400 to-indigo-600 bg-clip-text text-transparent">
                BLAST RADIUS ANALYZER
              </h1>
              <p className="text-xs text-slate-400">Service dependency mapping & failure propagation simulator</p>
            </div>
          </div>
        </div>

        {/* Server Status indicator */}
        <div className="flex items-center gap-4 bg-slate-900/60 backdrop-blur border border-slate-800/85 px-4 py-2 rounded-xl text-sm">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400 animate-pulse" />
            <span className="text-slate-300">Backend: <span className="font-semibold text-emerald-400">Online</span></span>
          </div>
          <div className="w-px h-4 bg-slate-800" />
          <div className="flex items-center gap-2">
            <span className="text-slate-400">Prisma database:</span>
            {backendStatus ? (
              <span className={`font-semibold ${backendStatus.database.startsWith('connected') ? 'text-emerald-400' : 'text-amber-450'}`}>
                {backendStatus.database === 'connected' ? 'PostgreSQL' : 'SQLite/Mock Fallback'}
              </span>
            ) : (
              <span className="text-amber-500 font-semibold">Offline Fallback</span>
            )}
          </div>
          <button 
            onClick={fetchData} 
            className="p-1 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded-md transition"
            title="Refresh connection"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Repository Analyzer Hero Card */}
      <section className="max-w-7xl mx-auto mb-8">
        <div className="bg-slate-900/40 border border-slate-850 backdrop-blur rounded-3xl p-6 md:p-8 shadow-xl relative overflow-hidden">
          <div className="absolute top-0 right-0 p-6 text-[10px] text-slate-700 font-mono hidden md:block">Static Code Scanner v2.0</div>
          
          <div className="max-w-3xl">
            <h2 className="text-xl font-extrabold tracking-wide text-slate-100 flex items-center gap-2.5 mb-2">
              <Globe className="w-6 h-6 text-brand-500" />
              Import & Map Remote Repository
            </h2>
            <p className="text-sm text-slate-400 mb-6">
              Paste a public GitHub repository link containing a root <code className="text-xs bg-slate-950 px-1.5 py-0.5 rounded text-indigo-300 font-mono">docker-compose.yml</code>. 
              The scanner will parse container service boundaries, scan source files (<code className="text-xs text-slate-300 font-mono">.js, .ts, .py, .go</code>) for connection URLs, and compile dynamic dependency paths.
            </p>

            <form onSubmit={handleAnalyzeRepo} className="flex flex-col sm:flex-row gap-3">
              <input
                type="url"
                required
                disabled={isAnalyzingRepo}
                placeholder="https://github.com/org/microservices-demo"
                value={repoUrlInput}
                onChange={(e) => setRepoUrlInput(e.target.value)}
                className="flex-1 bg-slate-950/80 border border-slate-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-brand-500 text-slate-200 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={isAnalyzingRepo}
                className="px-6 py-3 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-sm font-semibold transition flex items-center justify-center gap-2 disabled:opacity-50 min-w-[160px]"
              >
                {isAnalyzingRepo ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-t-2 border-white animate-spin" />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <Activity className="w-4 h-4" />
                    Analyze Repo
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* Notifications */}
      {message && (
        <div className="max-w-7xl mx-auto mb-6">
          <div className={`p-4 rounded-xl flex items-center justify-between border ${message.isError ? 'bg-rose-950/20 text-rose-300 border-rose-900/50' : 'bg-slate-900/40 text-indigo-300 border-indigo-950'}`}>
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-rose-400" />
              <span>{message.text}</span>
            </div>
            <button onClick={() => setMessage(null)} className="text-xs hover:underline text-slate-400">Dismiss</button>
          </div>
        </div>
      )}

      {/* Main Grid */}
      <main className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8">
        
        {/* Left Panel: Service Directory & Inputs */}
        <div className="lg:col-span-5 flex flex-col gap-8">
          
          {/* Services Inventory */}
          <div className="bg-slate-900/40 border border-slate-850 backdrop-blur rounded-2xl p-6 shadow-xl">
            <h2 className="text-lg font-bold tracking-wide text-slate-100 flex items-center gap-2 mb-4">
              <Server className="w-5 h-5 text-indigo-400" />
              Registered Services ({services.length})
            </h2>

            {isLoading ? (
              <div className="py-12 flex justify-center items-center">
                <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-brand-500" />
              </div>
            ) : services.length === 0 ? (
              <p className="text-sm text-slate-550 py-6 text-center">No services registered. Create one below to begin.</p>
            ) : (
              <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                {services.map((srv) => (
                  <div 
                    key={srv.id}
                    className={`flex items-center justify-between p-3.5 rounded-xl border transition ${selectedServiceId === srv.id ? 'bg-indigo-950/20 border-brand-500/80 shadow-[0_0_15px_rgba(99,102,241,0.05)]' : 'bg-slate-900/70 border-slate-800/80 hover:border-slate-700/80'}`}
                  >
                    <div className="flex items-center gap-3">
                      <Cpu className="w-5 h-5 text-indigo-400" />
                      <div>
                        <div className="font-semibold text-sm text-slate-200">{srv.name}</div>
                        {srv.repoUrl && (
                          <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5 font-mono">
                            <Globe className="w-3 h-3 text-slate-500" /> {srv.repoUrl}
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        setSelectedServiceId(srv.id);
                        runSimulation(srv.id);
                      }}
                      className={`text-xs px-3 py-1.5 rounded-lg font-medium transition ${selectedServiceId === srv.id ? 'bg-brand-600 text-white shadow' : 'bg-slate-800 hover:bg-slate-700 text-slate-300'}`}
                    >
                      Simulate Failure
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Service Registration Form */}
          <div className="bg-slate-900/40 border border-slate-850 backdrop-blur rounded-2xl p-6 shadow-xl">
            <h2 className="text-lg font-bold tracking-wide text-slate-100 flex items-center gap-2 mb-4">
              <PlusCircle className="w-5 h-5 text-indigo-400" />
              Register New Service
            </h2>
            
            <form onSubmit={handleAddService} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Service Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Authentication API"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  className="w-full bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-brand-500 text-slate-200"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Repository URL (optional)</label>
                <input
                  type="text"
                  placeholder="github.com/org/auth-service"
                  value={serviceRepo}
                  onChange={(e) => setServiceRepo(e.target.value)}
                  className="w-full bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-brand-500 text-slate-200 font-mono"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-sm font-semibold transition"
              >
                Add Service
              </button>
            </form>
          </div>

          {/* Dependency registration Form */}
          <div className="bg-slate-900/40 border border-slate-850 backdrop-blur rounded-2xl p-6 shadow-xl">
            <h2 className="text-lg font-bold tracking-wide text-slate-100 flex items-center gap-2 mb-4">
              <Network className="w-5 h-5 text-indigo-400" />
              Register Dependency Link ({dependencies.length})
            </h2>
            
            <form onSubmit={handleAddDependency} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1.5">Caller Service (Depends On)</label>
                  <select
                    required
                    value={depCaller}
                    onChange={(e) => setDepCaller(e.target.value)}
                    className="w-full bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-brand-500 text-slate-200"
                  >
                    <option value="">Select caller</option>
                    {services.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1.5">Callee Service (Provides API)</label>
                  <select
                    required
                    value={depCallee}
                    onChange={(e) => setDepCallee(e.target.value)}
                    className="w-full bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-brand-500 text-slate-200"
                  >
                    <option value="">Select callee</option>
                    {services.filter(s => Number(s.id) !== Number(depCaller)).map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Detection Method</label>
                <select
                  value={depDetectedVia}
                  onChange={(e) => setDepDetectedVia(e.target.value)}
                  className="w-full bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-brand-500 text-slate-200"
                >
                  <option value="manual">Manual Declaration</option>
                  <option value="auto">Distributed Tracing (Auto)</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={!depCaller || !depCallee}
                className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-indigo-400 disabled:opacity-50 hover:text-indigo-200 border border-slate-700 rounded-xl text-sm font-semibold transition"
              >
                Link Services
              </button>
            </form>
          </div>

        </div>

        {/* Right Panel: Interactive Canvas Map & Simulation Reports */}
        <div className="lg:col-span-7 flex flex-col gap-8">
          
          {/* React Flow Network Canvas Map */}
          <div className="bg-slate-900/40 border border-slate-850 backdrop-blur rounded-3xl p-6 shadow-xl flex flex-col">
            <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
              <div>
                <h2 className="text-lg font-bold tracking-wide text-slate-100 flex items-center gap-2">
                  <Network className="w-5 h-5 text-indigo-400" />
                  Service Dependency Topology Map
                </h2>
                <p className="text-xs text-slate-400">Interactive live graph. Click nodes to run blast-radius calculations.</p>
              </div>
              
              <div className="flex items-center gap-2">
                <button
                  onClick={handleFetchDeployOrder}
                  disabled={isFetchingDeployOrder}
                  className="text-xs px-3 py-1.5 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white rounded-lg font-medium transition flex items-center gap-1.5"
                >
                  <Activity className="w-3.5 h-3.5" />
                  {isFetchingDeployOrder ? 'Sorting...' : 'Show Deploy Order'}
                </button>
                {(selectedServiceId || deployOrderResult || cycleError) && (
                  <button
                    onClick={handleResetAllSidebars}
                    className="text-xs px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 hover:text-white rounded-lg text-slate-300 font-medium transition"
                  >
                    Reset Map
                  </button>
                )}
              </div>
            </div>

            {/* Canvas & Sidebar Split Panel */}
            <div className="flex-1 flex flex-col lg:flex-row gap-6 min-h-[480px]">
              
              {/* Canvas Container */}
              <div className="flex-1 rounded-2xl overflow-hidden border border-slate-800/80 bg-slate-950/60 relative min-h-[380px] lg:min-h-auto">
                {services.length === 0 ? (
                  <div className="absolute inset-0 flex items-center justify-center text-slate-500 text-sm">
                    No topology data. Add services or analyze a repository above to map.
                  </div>
                ) : (
                  <ReactFlow
                    nodes={nodes}
                    edges={edges}
                    onNodesChange={onNodesChange}
                    onEdgesChange={onEdgesChange}
                    onNodeClick={onNodeClick}
                    fitView
                    minZoom={0.5}
                    maxZoom={1.5}
                  >
                    <Background color="#334155" gap={16} size={1} />
                    <Controls className="bg-slate-900 border border-slate-800 text-slate-200 rounded-lg p-1" />
                  </ReactFlow>
                )}

                {/* Floating Graph Legend */}
                <div className="absolute bottom-4 left-4 bg-slate-900/90 backdrop-blur border border-slate-800/80 p-3 rounded-xl text-[10px] space-y-1.5 pointer-events-none shadow-lg max-w-[170px]">
                  <div className="font-bold text-slate-300 uppercase tracking-wider text-[9px] mb-1">Graph Legend</div>
                  <div className="flex items-center gap-2 text-slate-400">
                    <div className="w-2.5 h-2.5 rounded bg-rose-500/20 border border-rose-500" />
                    <span>Failed API (Clicked)</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-400">
                    <div className="w-2.5 h-2.5 rounded bg-rose-950/20 border border-rose-800/60" />
                    <span>Impacted Upstream</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-400">
                    <div className="w-2.5 h-0.5 bg-indigo-500" />
                    <span>Manual Link</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-400 font-mono">
                    <div className="w-2.5 h-0.5 border-t border-dashed border-indigo-400" />
                    <span>Auto-Detected Link</span>
                  </div>
                </div>
              </div>

              {/* Sidebar Panel: Click Simulation Details */}
              {selectedServiceId && blastRadiusResult && (
                <div className="w-full lg:w-[280px] bg-slate-955 border border-slate-850 backdrop-blur rounded-2xl p-5 flex flex-col shadow-xl max-h-[480px] overflow-y-auto">
                  <div className="border-b border-slate-800 pb-3 mb-4 flex justify-between items-center">
                    <div>
                      <span className="text-[9px] font-bold text-rose-500 uppercase tracking-wider block">FAILURE SIMULATION</span>
                      <h3 className="text-sm font-bold text-slate-100 truncate max-w-[180px]">{blastRadiusResult.serviceName}</h3>
                    </div>
                    <button
                      onClick={handleResetAllSidebars}
                      className="text-[10px] text-slate-400 hover:text-slate-200"
                    >
                      Clear
                    </button>
                  </div>

                  <div className="mb-4">
                    <div className="text-xs text-slate-400 font-medium">Affected Callers</div>
                    <div className="text-2xl font-extrabold text-rose-500 mt-0.5">
                      {blastRadiusResult.affectedServices.length} {blastRadiusResult.affectedServices.length === 1 ? 'service' : 'services'}
                    </div>
                  </div>

                  <div className="flex-1 flex flex-col">
                    <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">Upstream Failure Paths</h4>
                    
                    {isSimulating ? (
                      <div className="py-8 flex justify-center items-center">
                        <div className="animate-spin rounded-full h-5 w-5 border-t-2 border-rose-500" />
                      </div>
                    ) : blastRadiusResult.affectedServices.length === 0 ? (
                      <div className="flex-1 flex items-center justify-center border border-dashed border-slate-800/80 rounded-xl p-4 text-center">
                        <p className="text-xs text-slate-500">No caller services are affected by this failure.</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {blastRadiusResult.affectedServices.map((srv) => (
                          <div 
                            key={srv.id}
                            className="bg-slate-900/60 border border-rose-950/20 rounded-xl p-3 flex justify-between items-center transition hover:border-rose-900/40"
                          >
                            <div>
                              <div className="text-xs font-semibold text-slate-200">{srv.name}</div>
                              <span className="text-[9px] text-slate-400 uppercase mt-0.5 block">Service ID: {srv.id}</span>
                            </div>
                            <span className="text-[10px] bg-rose-950/40 text-rose-400 border border-rose-900/40 px-2.5 py-1 rounded-lg font-mono font-semibold">
                              {srv.distance} {srv.distance === 1 ? 'hop' : 'hops'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Sidebar Panel: Deployment Sequence Planning */}
              {((deployOrderResult || cycleError || isFetchingDeployOrder) && !selectedServiceId) && (
                <div className="w-full lg:w-[280px] bg-slate-955 border border-slate-850 backdrop-blur rounded-2xl p-5 flex flex-col shadow-xl max-h-[480px] overflow-y-auto">
                  <div className="border-b border-slate-800 pb-3 mb-4 flex justify-between items-center">
                    <div>
                      <span className="text-[9px] font-bold text-indigo-500 uppercase tracking-wider block">SYSTEM OPERATIONS</span>
                      <h3 className="text-sm font-bold text-slate-100">Deployment Planner</h3>
                    </div>
                    <button
                      onClick={handleResetAllSidebars}
                      className="text-[10px] text-slate-400 hover:text-slate-200"
                    >
                      Clear
                    </button>
                  </div>

                  {isFetchingDeployOrder ? (
                    <div className="py-8 flex flex-col items-center justify-center">
                      <div className="animate-spin rounded-full h-5 w-5 border-t-2 border-brand-500 mb-2" />
                      <p className="text-xs text-slate-450">Sorting services...</p>
                    </div>
                  ) : cycleError ? (
                    <div className="space-y-4">
                      {/* Cycle Warning Banner */}
                      <div className="p-3.5 bg-rose-950/20 border border-rose-800/40 rounded-xl text-rose-300">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                          <div>
                            <div className="text-xs font-bold text-rose-200">Dependency Cycle Detected!</div>
                            <p className="text-[10px] text-rose-450 mt-1 leading-normal">
                              {cycleError.message}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Path involved */}
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-2">Cycle Loop Path</span>
                        <div className="space-y-2">
                          {cycleError.cycle.map((srvName, index) => (
                            <div 
                              key={index}
                              className="bg-rose-955 border border-rose-900/25 rounded-lg px-3 py-2 text-xs flex items-center justify-between"
                            >
                              <span className="font-semibold text-rose-200">{srvName}</span>
                              <span className="text-[9px] bg-rose-950/30 text-rose-400 px-1.5 py-0.5 rounded border border-rose-900/30 font-mono">Node {index + 1}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : deployOrderResult ? (
                    <div className="flex-1 flex flex-col">
                      <div className="mb-4">
                        <span className="text-xs text-slate-450 font-medium">Safe deployment list</span>
                        <div className="text-2xl font-extrabold text-emerald-400 mt-0.5">
                          {deployOrderResult.length} {deployOrderResult.length === 1 ? 'service' : 'services'}
                        </div>
                      </div>

                      <div className="space-y-2 flex-1">
                        <span className="text-[10px] font-bold text-slate-450 uppercase tracking-wider block mb-2">Sequence Order</span>
                        <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                          {deployOrderResult.map((srv, index) => (
                            <div 
                              key={srv.id}
                              className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 flex items-center gap-3 transition hover:border-slate-700"
                            >
                              <div className="w-6 h-6 rounded-lg bg-emerald-950/40 text-emerald-400 border border-emerald-900/40 flex items-center justify-center font-mono text-xs font-bold shrink-0">
                                {index + 1}
                              </div>
                              <div className="truncate">
                                <div className="text-xs font-semibold text-slate-200 truncate">{srv.name}</div>
                                <span className="text-[8px] text-slate-500 font-mono">ID: {srv.id}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              )}

            </div>
          </div>

        </div>

      </main>

      {/* Footer */}
      <footer className="max-w-7xl mx-auto mt-16 pt-8 border-t border-slate-800/80 text-center text-xs text-slate-500">
        <p>© 2026 Blast Radius Analyzer. Generated as a robust monorepo setup leveraging Node/Express, React, TypeScript, Tailwind CSS, and Prisma ORM.</p>
      </footer>
    </div>
  );
}

export default App;
