import express, { Request, Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import prisma from './db';
import fs from 'fs';
import path from 'path';
import { simpleGit } from 'simple-git';
import yaml from 'js-yaml';

dotenv.config();

const app = express();
const port = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// In-Memory Fallback Mock Data for demo purposes if DB is not connected
const MOCK_SERVICES = [
  { id: 1, name: "Auth Service", repoUrl: "github.com/org/auth-service", createdAt: new Date() },
  { id: 2, name: "User DB", repoUrl: "github.com/org/user-db", createdAt: new Date() },
  { id: 3, name: "Product API", repoUrl: "github.com/org/product-api", createdAt: new Date() },
  { id: 4, name: "Payment Gateway Integration", repoUrl: "github.com/org/payments", createdAt: new Date() },
  { id: 5, name: "Web Front-end", repoUrl: "github.com/org/frontend", createdAt: new Date() },
  { id: 6, name: "Notification worker", repoUrl: "github.com/org/comms", createdAt: new Date() }
];

const MOCK_DEPENDENCIES = [
  { id: 1, callerId: 1, calleeId: 2, detectedVia: "auto" }, // Auth Service depends on User DB
  { id: 2, callerId: 3, calleeId: 2, detectedVia: "auto" }, // Product API depends on User DB
  { id: 3, callerId: 5, calleeId: 1, detectedVia: "manual" }, // Front-end depends on Auth Service
  { id: 4, callerId: 5, calleeId: 3, detectedVia: "manual" }, // Front-end depends on Product API
  { id: 5, callerId: 1, calleeId: 4, detectedVia: "auto" }, // Auth Service depends on Payment Gateway
  { id: 6, callerId: 1, calleeId: 6, detectedVia: "auto" }  // Auth Service depends on Notification worker
];

// Helper to check if Database is connected and working
async function isDbConnected(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch (error) {
    return false;
  }
}

// Helper to recursively list files in directory
function getAllFiles(dirPath: string, arrayOfFiles: string[] = []): string[] {
  const files = fs.readdirSync(dirPath);

  files.forEach((file) => {
    const filePath = path.join(dirPath, file);
    if (fs.statSync(filePath).isDirectory()) {
      if (file !== '.git' && file !== 'node_modules') {
        getAllFiles(filePath, arrayOfFiles);
      }
    } else {
      arrayOfFiles.push(filePath);
    }
  });

  return arrayOfFiles;
}

// Helper to match file path to service name
function getFileService(relativeFilePath: string, services: string[], serviceMappings: { [key: string]: string[] }): string | null {
  const normalizedPath = relativeFilePath.replace(/\\/g, '/').toLowerCase();
  const segments = normalizedPath.split('/');

  // Check build context prefixes first
  for (const service of services) {
    const prefixes = serviceMappings[service] || [];
    for (const prefix of prefixes) {
      if (normalizedPath.startsWith(prefix + '/') || normalizedPath === prefix) {
        return service;
      }
    }
  }

  // Check folder segments
  for (const segment of segments) {
    if (services.some(s => s.toLowerCase() === segment)) {
      return services.find(s => s.toLowerCase() === segment) || null;
    }
  }

  return null;
}

// 1. Health & Status Endpoint
app.get('/api/status', async (req: Request, res: Response) => {
  const dbConnected = await isDbConnected();
  res.json({
    status: 'online',
    database: dbConnected ? 'connected' : 'offline_using_fallback_mock_data',
    timestamp: new Date()
  });
});

// 2. Fetch all services
app.get('/api/components', async (req: Request, res: Response) => {
  try {
    const dbConnected = await isDbConnected();
    if (dbConnected) {
      const services = await prisma.service.findMany({
        include: {
          outgoingDeps: true,
          incomingDeps: true
        }
      });
      return res.json(services);
    }
  } catch (e) {
    console.error("Database query failed, falling back to mock data:", e);
  }
  
  // Fallback
  res.json(MOCK_SERVICES.map(s => ({
    ...s,
    outgoingDeps: MOCK_DEPENDENCIES.filter(d => d.callerId === s.id),
    incomingDeps: MOCK_DEPENDENCIES.filter(d => d.calleeId === s.id)
  })));
});

// 3. Create a service
app.post('/api/components', async (req: Request, res: Response) => {
  const { name, repoUrl } = req.body;
  if (!name) {
    return res.status(400).json({ error: "Missing required fields: name" });
  }

  try {
    const dbConnected = await isDbConnected();
    if (dbConnected) {
      const newService = await prisma.service.create({
        data: { name, repoUrl }
      });
      return res.status(201).json(newService);
    }
  } catch (e) {
    console.error("Database operation failed:", e);
  }

  // Fallback (In-memory mock add)
  const mockNew = {
    id: Math.max(...MOCK_SERVICES.map(s => s.id), 0) + 1,
    name,
    repoUrl: repoUrl || null,
    createdAt: new Date()
  };
  MOCK_SERVICES.push(mockNew);
  res.status(201).json(mockNew);
});

// 3b. Create a service (manual-edit spec endpoint)
app.post('/api/services', async (req: Request, res: Response) => {
  const { name, repoUrl } = req.body;
  if (!name) {
    return res.status(400).json({ error: "Missing required fields: name" });
  }

  try {
    const dbConnected = await isDbConnected();
    if (dbConnected) {
      const newService = await prisma.service.create({
        data: { name, repoUrl }
      });
      return res.status(201).json(newService);
    }
  } catch (e) {
    console.error("Database operation failed:", e);
  }

  // Fallback (In-memory mock add)
  const mockNew = {
    id: Math.max(...MOCK_SERVICES.map(s => s.id), 0) + 1,
    name,
    repoUrl: repoUrl || null,
    createdAt: new Date()
  };
  MOCK_SERVICES.push(mockNew);
  res.status(201).json(mockNew);
});

// 4. Fetch all dependencies
app.get('/api/dependencies', async (req: Request, res: Response) => {
  try {
    const dbConnected = await isDbConnected();
    if (dbConnected) {
      const deps = await prisma.dependency.findMany();
      return res.json(deps);
    }
  } catch (e) {
    console.error("Database query failed, falling back to mock dependencies:", e);
  }
  res.json(MOCK_DEPENDENCIES);
});

// 5. Create dependency
app.post('/api/dependencies', async (req: Request, res: Response) => {
  const { sourceId, targetId, detectedVia } = req.body; // map sourceId -> callerId, targetId -> calleeId from frontend
  if (!sourceId || !targetId) {
    return res.status(400).json({ error: "Missing required fields: sourceId and targetId" });
  }

  const callerId = Number(sourceId);
  const calleeId = Number(targetId);

  try {
    const dbConnected = await isDbConnected();
    if (dbConnected) {
      const newDep = await prisma.dependency.create({
        data: {
          callerId,
          calleeId,
          detectedVia: detectedVia || 'manual'
        }
      });
      return res.status(201).json(newDep);
    }
  } catch (e) {
    console.error("Database operation failed:", e);
  }

  // Fallback
  const mockDep = {
    id: Math.max(...MOCK_DEPENDENCIES.map(d => d.id), 0) + 1,
    callerId,
    calleeId,
    detectedVia: detectedVia || 'manual'
  };
  MOCK_DEPENDENCIES.push(mockDep);
  res.status(201).json(mockDep);
});

// 5b. Analyze repository for docker-compose services and dependencies
app.post('/api/analyze', async (req: Request, res: Response) => {
  const { repoUrl } = req.body;
  if (!repoUrl) {
    return res.status(400).json({ error: "Missing required field: repoUrl" });
  }

  const tempParent = path.join(__dirname, '../temp');
  if (!fs.existsSync(tempParent)) {
    fs.mkdirSync(tempParent, { recursive: true });
  }
  const tempDir = fs.mkdtempSync(path.join(tempParent, 'clone-'));

  try {
    const git = simpleGit();
    await git.clone(repoUrl, tempDir, ['--depth', '1']);

    let composePath = path.join(tempDir, 'docker-compose.yml');
    if (!fs.existsSync(composePath)) {
      composePath = path.join(tempDir, 'docker-compose.yaml');
    }

    if (!fs.existsSync(composePath)) {
      return res.status(404).json({ error: "No docker-compose.yml or docker-compose.yaml file found in the root of the repository." });
    }

    const fileContent = fs.readFileSync(composePath, 'utf8');
    const doc = yaml.load(fileContent) as any;

    if (!doc || typeof doc !== 'object' || !doc.services || typeof doc.services !== 'object') {
      return res.status(400).json({ error: "Invalid docker-compose file: 'services' key is missing or invalid." });
    }

    const servicesList = Object.keys(doc.services);

    // Extract build context mappings
    const serviceMappings: { [key: string]: string[] } = {};
    servicesList.forEach(service => {
      serviceMappings[service] = [service.toLowerCase()];
      const srvDef = doc.services[service];
      if (srvDef && srvDef.build) {
        let buildDir = '';
        if (typeof srvDef.build === 'string') {
          buildDir = srvDef.build;
        } else if (typeof srvDef.build === 'object' && srvDef.build.context) {
          buildDir = srvDef.build.context;
        }
        if (buildDir) {
          const cleanDir = buildDir.replace(/^\.\//, '').replace(/\/$/, '').toLowerCase();
          if (cleanDir && cleanDir !== '.' && !serviceMappings[service].includes(cleanDir)) {
            serviceMappings[service].push(cleanDir);
          }
        }
      }
    });

    // Recursively scan files
    const allFiles = getAllFiles(tempDir);
    const validExtensions = ['.js', '.ts', '.py', '.go'];
    const scannedDependencies: { caller: string; callee: string }[] = [];

    allFiles.forEach(file => {
      const ext = path.extname(file).toLowerCase();
      if (!validExtensions.includes(ext)) return;

      const relativePath = path.relative(tempDir, file);
      const callerService = getFileService(relativePath, servicesList, serviceMappings);
      if (!callerService) return;

      try {
        const content = fs.readFileSync(file, 'utf8');

        // Look for references to other services
        servicesList.forEach(calleeService => {
          if (calleeService === callerService) return;

          // Check pattern 1: Uppercase env references (e.g. AUTH_SERVICE_URL)
          const cleanCallee = calleeService.toUpperCase().replace(/[-.]/g, '_');
          const upperUrlPattern = `${cleanCallee}_URL`;
          const upperApiPattern = `${cleanCallee}_API`;

          let matched = content.includes(upperUrlPattern) || content.includes(upperApiPattern);

          // Check pattern 2: String literal containing container name as hostname
          if (!matched) {
            const escapedCallee = calleeService.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
            const literalRegex = new RegExp(`(['"])(?:https?:\\/\\/)?${escapedCallee}(?::\\d+)?(?:\\/\\S*)?\\1`, 'i');
            matched = literalRegex.test(content);
          }

          if (matched) {
            const alreadyLogged = scannedDependencies.some(d => d.caller === callerService && d.callee === calleeService);
            if (!alreadyLogged) {
              scannedDependencies.push({ caller: callerService, callee: calleeService });
            }
          }
        });
      } catch (err) {
        console.error(`Failed to scan file ${file}:`, err);
      }
    });

    // Save to Database (Prisma) or Fallback In-Memory
    const dbConnected = await isDbConnected();
    if (dbConnected) {
      const serviceDbMap = new Map<string, number>();

      for (const name of servicesList) {
        const srv = await prisma.service.upsert({
          where: { name },
          update: { repoUrl },
          create: { name, repoUrl }
        });
        serviceDbMap.set(name, srv.id);
      }

      for (const dep of scannedDependencies) {
        const callerId = serviceDbMap.get(dep.caller);
        const calleeId = serviceDbMap.get(dep.callee);
        if (callerId && calleeId) {
          await prisma.dependency.upsert({
            where: {
              callerId_calleeId: {
                callerId,
                calleeId
              }
            },
            update: { detectedVia: 'auto' },
            create: {
              callerId,
              calleeId,
              detectedVia: 'auto'
            }
          });
        }
      }
    } else {
      // In-Memory Fallback update
      for (const name of servicesList) {
        let existing = MOCK_SERVICES.find(s => s.name === name);
        if (!existing) {
          existing = {
            id: Math.max(...MOCK_SERVICES.map(s => s.id), 0) + 1,
            name,
            repoUrl: repoUrl || null,
            createdAt: new Date()
          };
          MOCK_SERVICES.push(existing);
        } else {
          existing.repoUrl = repoUrl || existing.repoUrl;
        }
      }

      const serviceIdMap = new Map<string, number>();
      MOCK_SERVICES.forEach(s => serviceIdMap.set(s.name, s.id));

      for (const dep of scannedDependencies) {
        const callerId = serviceIdMap.get(dep.caller);
        const calleeId = serviceIdMap.get(dep.callee);
        if (callerId && calleeId) {
          const existingDep = MOCK_DEPENDENCIES.find(d => d.callerId === callerId && d.calleeId === calleeId);
          if (!existingDep) {
            MOCK_DEPENDENCIES.push({
              id: Math.max(...MOCK_DEPENDENCIES.map(d => d.id), 0) + 1,
              callerId,
              calleeId,
              detectedVia: 'auto'
            });
          } else {
            existingDep.detectedVia = 'auto';
          }
        }
      }
    }

    res.json({
      repoUrl,
      services: servicesList,
      dependenciesDetected: scannedDependencies
    });
  } catch (error: any) {
    console.error("Cloning or parsing error:", error);
    res.status(500).json({ error: `Failed to analyze repository: ${error.message || error}` });
  } finally {
    // Clean up temporary clone dir
    try {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch (cleanupError) {
      console.error("Failed to clean up temp directory:", cleanupError);
    }
  }
});

// 6. Calculate Blast Radius of a failure
// Failure propagates backward through dependencies (i.e. if X fails, any caller calling X is affected)
// Formula details: We do a BFS traversal starting at X, walking upstream (from callee to caller).
app.get('/api/analyze/:componentId', async (req: Request, res: Response) => {
  const compId = Number(req.params.componentId);

  let services: any[] = [];
  let dependencies: any[] = [];

  try {
    const dbConnected = await isDbConnected();
    if (dbConnected) {
      services = await prisma.service.findMany();
      dependencies = await prisma.dependency.findMany();
    } else {
      services = MOCK_SERVICES;
      dependencies = MOCK_DEPENDENCIES;
    }
  } catch (e) {
    services = MOCK_SERVICES;
    dependencies = MOCK_DEPENDENCIES;
  }

  const startService = services.find(s => s.id === compId);
  if (!startService) {
    return res.status(404).json({ error: "Service not found" });
  }

  // Graph representation of dependencies
  // Map of serviceId -> list of incoming callers (callers that depend on this callee)
  const callersGraph: { [key: number]: any[] } = {};
  services.forEach(s => {
    callersGraph[s.id] = [];
  });

  dependencies.forEach(dep => {
    // If callerId depends on calleeId, then failure of calleeId impacts callerId
    if (callersGraph[dep.calleeId]) {
      callersGraph[dep.calleeId].push({
        callerId: dep.callerId,
        detectedVia: dep.detectedVia
      });
    }
  });

  // BFS Traversal
  const queue: { id: number; depth: number }[] = [];
  queue.push({ id: compId, depth: 0 });

  const visited = new Set<number>();
  const affected: any[] = [];
  let totalScore = 0;

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.id)) continue;
    visited.add(current.id);

    const srv = services.find(s => s.id === current.id);
    if (!srv) continue;

    // Calculation: depth penalty reduces impact as steps increase
    const depthFactor = Math.pow(0.7, current.depth);
    const individualScore = Number((depthFactor * 10).toFixed(1));

    if (current.id !== compId) {
      affected.push({
        id: srv.id,
        name: srv.name,
        repoUrl: srv.repoUrl,
        depth: current.depth,
        impactScore: individualScore
      });
      totalScore += individualScore;
    }

    // Traverse upstream callers
    const neighbors = callersGraph[current.id] || [];
    neighbors.forEach(neighbor => {
      if (!visited.has(neighbor.callerId)) {
        queue.push({
          id: neighbor.callerId,
          depth: current.depth + 1
        });
      }
    });
  }

  // Calculate generic blast radius ratio
  const maxPossibleScore = services.length * 10; // estimate
  const blastRadiusRatio = Math.min(100, Math.round((totalScore / (maxPossibleScore || 1)) * 100));

  res.json({
    targetComponent: startService,
    affectedCount: affected.length,
    totalImpactScore: Number(totalScore.toFixed(1)),
    blastRadiusPercentage: blastRadiusRatio,
    affectedComponents: affected
  });
});

app.get('/api/blast-radius/:serviceId', async (req: Request, res: Response) => {
  const serviceId = Number(req.params.serviceId);

  let services: any[] = [];
  let dependencies: any[] = [];

  try {
    const dbConnected = await isDbConnected();
    if (dbConnected) {
      services = await prisma.service.findMany();
      dependencies = await prisma.dependency.findMany();
    } else {
      services = MOCK_SERVICES;
      dependencies = MOCK_DEPENDENCIES;
    }
  } catch (e) {
    services = MOCK_SERVICES;
    dependencies = MOCK_DEPENDENCIES;
  }

  const startService = services.find(s => s.id === serviceId);
  if (!startService) {
    return res.status(404).json({ error: "Service not found" });
  }

  // Graph representation of dependencies
  // Map of serviceId -> list of caller IDs (services that depend on this service)
  const callersGraph: { [key: number]: number[] } = {};
  services.forEach(s => {
    callersGraph[s.id] = [];
  });

  dependencies.forEach(dep => {
    if (callersGraph[dep.calleeId]) {
      callersGraph[dep.calleeId].push(dep.callerId);
    }
  });

  // BFS Traversal
  const queue: { id: number; distance: number }[] = [];
  queue.push({ id: serviceId, distance: 0 });

  const visited = new Set<number>();
  const affected: { id: number; name: string; distance: number }[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.id)) continue;
    visited.add(current.id);

    if (current.id !== serviceId) {
      const srv = services.find(s => s.id === current.id);
      affected.push({
        id: current.id,
        name: srv ? srv.name : 'Unknown',
        distance: current.distance
      });
    }

    const neighbors = callersGraph[current.id] || [];
    neighbors.forEach(callerId => {
      if (!visited.has(callerId)) {
        queue.push({ id: callerId, distance: current.distance + 1 });
      }
    });
  }

  res.json({
    serviceId,
    serviceName: startService.name,
    affectedServices: affected
  });
});

app.get('/api/deploy-order', async (req: Request, res: Response) => {
  let services: any[] = [];
  let dependencies: any[] = [];

  try {
    const dbConnected = await isDbConnected();
    if (dbConnected) {
      services = await prisma.service.findMany();
      dependencies = await prisma.dependency.findMany();
    } else {
      services = MOCK_SERVICES;
      dependencies = MOCK_DEPENDENCIES;
    }
  } catch (e) {
    services = MOCK_SERVICES;
    dependencies = MOCK_DEPENDENCIES;
  }

  // Adjacency list: node -> list of dependencies (nodes it calls / depends on)
  const adjacencyList: { [key: number]: number[] } = {};
  services.forEach(s => {
    adjacencyList[s.id] = [];
  });

  dependencies.forEach(dep => {
    if (adjacencyList[dep.callerId]) {
      adjacencyList[dep.callerId].push(dep.calleeId);
    }
  });

  const state: { [key: number]: number } = {}; // 0 = unvisited, 1 = visiting, 2 = visited
  services.forEach(s => {
    state[s.id] = 0;
  });

  const result: number[] = [];
  const cycleStack: number[] = [];
  let hasCycle = false;
  let cycleServices: string[] = [];

  function visit(nodeId: number): boolean {
    if (state[nodeId] === 1) {
      // Cycle detected
      const startIdx = cycleStack.indexOf(nodeId);
      const cycleIds = startIdx !== -1 ? cycleStack.slice(startIdx) : [nodeId];
      cycleServices = cycleIds.map(id => {
        const s = services.find(srv => srv.id === id);
        return s ? s.name : `Service ${id}`;
      });
      hasCycle = true;
      return false;
    }

    if (state[nodeId] === 2) {
      return true;
    }

    state[nodeId] = 1;
    cycleStack.push(nodeId);

    const neighbors = adjacencyList[nodeId] || [];
    for (const neighborId of neighbors) {
      if (!visit(neighborId)) {
        return false;
      }
    }

    cycleStack.pop();
    state[nodeId] = 2;
    result.push(nodeId);
    return true;
  }

  for (const s of services) {
    if (state[s.id] === 0) {
      if (!visit(s.id)) {
        break;
      }
    }
  }

  if (hasCycle) {
    return res.status(400).json({
      error: "Cycle detected in service dependencies. Safe deployment order cannot be calculated.",
      cycle: cycleServices
    });
  }

  const deployOrder = result.map(id => {
    const srv = services.find(s => s.id === id);
    return {
      id,
      name: srv ? srv.name : 'Unknown',
      repoUrl: srv ? srv.repoUrl : null
    };
  });

  res.json({
    deployOrder
  });
});

app.get('/api/cycles', async (req: Request, res: Response) => {
  let services: any[] = [];
  let dependencies: any[] = [];

  try {
    const dbConnected = await isDbConnected();
    if (dbConnected) {
      services = await prisma.service.findMany();
      dependencies = await prisma.dependency.findMany();
    } else {
      services = MOCK_SERVICES;
      dependencies = MOCK_DEPENDENCIES;
    }
  } catch (e) {
    services = MOCK_SERVICES;
    dependencies = MOCK_DEPENDENCIES;
  }

  // Adjacency list: node -> list of dependencies (nodes it calls / depends on)
  const adjacencyList: { [key: number]: number[] } = {};
  services.forEach(s => {
    adjacencyList[s.id] = [];
  });

  dependencies.forEach(dep => {
    if (adjacencyList[dep.callerId]) {
      adjacencyList[dep.callerId].push(dep.calleeId);
    }
  });

  const cycles: number[][] = [];
  const path: number[] = [];
  const visited = new Set<number>();

  function findCyclesDFS(startNodeId: number, currentNodeId: number) {
    path.push(currentNodeId);
    visited.add(currentNodeId);

    const neighbors = adjacencyList[currentNodeId] || [];
    for (const neighborId of neighbors) {
      if (neighborId === startNodeId) {
        // Cycle detected, record it
        cycles.push([...path]);
      } else if (!visited.has(neighborId) && neighborId > startNodeId) {
        // To prevent duplicate rotations (e.g. A-B-A vs B-A-B), only visit nodes > startNodeId
        findCyclesDFS(startNodeId, neighborId);
      }
    }

    path.pop();
    visited.delete(currentNodeId);
  }

  services.forEach(s => {
    findCyclesDFS(s.id, s.id);
  });

  const resultCycles = cycles.map(cycleIds => {
    return cycleIds.map(id => {
      const srv = services.find(s => s.id === id);
      return {
        id,
        name: srv ? srv.name : `Service ${id}`
      };
    });
  });

  res.json({
    cyclesCount: resultCycles.length,
    cycles: resultCycles
  });
});

app.listen(port, () => {
  console.log(`[server]: Server is running at http://localhost:${port}`);
});
