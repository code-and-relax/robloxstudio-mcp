import express from 'express';
import cors from 'cors';
export function createHttpServer(tools, bridge) {
    const app = express();
    let pluginConnected = false;
    let mcpServerActive = false;
    let lastMCPActivity = 0;
    let mcpServerStartTime = 0;
    let lastPluginActivity = 0;
    const setMCPServerActive = (active) => {
        mcpServerActive = active;
        if (active) {
            mcpServerStartTime = Date.now();
            lastMCPActivity = Date.now();
        } else {
            mcpServerStartTime = 0;
            lastMCPActivity = 0;
        }
    };
    const trackMCPActivity = () => {
        if (mcpServerActive) {
            lastMCPActivity = Date.now();
        }
    };
    const isMCPServerActive = () => {
        return mcpServerActive;
    };
    const isPluginConnected = () => {
        // Extended to 35s for long-poll compatibility (25s hold + margin)
        return pluginConnected && (Date.now() - lastPluginActivity < 35000);
    };
    app.use(cors());
    app.use(express.json({ limit: '50mb' }));
    app.use(express.urlencoded({ limit: '50mb', extended: true }));

    // Health check
    app.get('/health', (req, res) => {
        res.json({
            status: 'ok',
            service: 'robloxstudio-mcp-enhanced',
            version: '2.0.0',
            pluginConnected,
            mcpServerActive: isMCPServerActive(),
            uptime: mcpServerActive ? Date.now() - mcpServerStartTime : 0
        });
    });

    app.post('/ready', (req, res) => {
        pluginConnected = true;
        lastPluginActivity = Date.now();
        res.json({ success: true });
    });

    app.post('/disconnect', (req, res) => {
        pluginConnected = false;
        bridge.clearAllPendingRequests();
        res.json({ success: true });
    });

    app.get('/status', (req, res) => {
        res.json({
            pluginConnected,
            mcpServerActive: isMCPServerActive(),
            lastMCPActivity,
            uptime: mcpServerActive ? Date.now() - mcpServerStartTime : 0
        });
    });

    // Long-poll endpoint: holds connection up to 25s until a request is available
    app.get('/poll', async (req, res) => {
        if (!pluginConnected) {
            pluginConnected = true;
        }
        lastPluginActivity = Date.now();

        if (!isMCPServerActive()) {
            res.status(503).json({
                error: 'MCP server not connected',
                pluginConnected: true,
                mcpConnected: false,
                request: null
            });
            return;
        }

        trackMCPActivity();

        let clientDisconnected = false;
        let claimedRequestId = null;

        req.on('close', () => {
            clientDisconnected = true;
            // If we claimed a request but the client disconnected, unclaim it
            if (claimedRequestId) {
                bridge.unclaimRequest(claimedRequestId);
            }
        });

        try {
            const pendingRequest = await bridge.waitForRequest(25000);
            lastPluginActivity = Date.now();

            if (clientDisconnected) {
                // Client left while we were waiting
                if (pendingRequest) {
                    bridge.unclaimRequest(pendingRequest.requestId);
                }
                return;
            }

            if (pendingRequest) {
                claimedRequestId = pendingRequest.requestId;
                res.json({
                    request: pendingRequest.request,
                    requestId: pendingRequest.requestId,
                    mcpConnected: true,
                    pluginConnected: true
                });
                claimedRequestId = null; // Successfully sent, don't unclaim
            } else {
                res.json({
                    request: null,
                    mcpConnected: true,
                    pluginConnected: true
                });
            }
        } catch (err) {
            if (!clientDisconnected) {
                res.json({
                    request: null,
                    mcpConnected: true,
                    pluginConnected: true
                });
            }
        }
    });

    // Response endpoint for Studio plugin
    app.post('/response', (req, res) => {
        const { requestId, response, error } = req.body;
        if (error) {
            bridge.rejectRequest(requestId, error);
        } else {
            bridge.resolveRequest(requestId, response);
        }
        res.json({ success: true });
    });

    // MCP activity tracking middleware
    app.use('/mcp/*', (req, res, next) => {
        trackMCPActivity();
        next();
    });

    // === EXISTING MCP tool proxy endpoints ===
    app.post('/mcp/get_file_tree', async (req, res) => {
        try { res.json(await tools.getFileTree(req.body.path)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/search_files', async (req, res) => {
        try { res.json(await tools.searchFiles(req.body.query, req.body.searchType)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_place_info', async (req, res) => {
        try { res.json(await tools.getPlaceInfo()); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_services', async (req, res) => {
        try { res.json(await tools.getServices(req.body.serviceName)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/search_objects', async (req, res) => {
        try { res.json(await tools.searchObjects(req.body.query, req.body.searchType, req.body.propertyName)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_instance_properties', async (req, res) => {
        try { res.json(await tools.getInstanceProperties(req.body.instancePath)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_instance_children', async (req, res) => {
        try { res.json(await tools.getInstanceChildren(req.body.instancePath)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/search_by_property', async (req, res) => {
        try { res.json(await tools.searchByProperty(req.body.propertyName, req.body.propertyValue)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_class_info', async (req, res) => {
        try { res.json(await tools.getClassInfo(req.body.className)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/mass_set_property', async (req, res) => {
        try { res.json(await tools.massSetProperty(req.body.paths, req.body.propertyName, req.body.propertyValue)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/mass_get_property', async (req, res) => {
        try { res.json(await tools.massGetProperty(req.body.paths, req.body.propertyName)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/create_object_with_properties', async (req, res) => {
        try { res.json(await tools.createObjectWithProperties(req.body.className, req.body.parent, req.body.name, req.body.properties)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/mass_create_objects', async (req, res) => {
        try { res.json(await tools.massCreateObjects(req.body.objects)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/mass_create_objects_with_properties', async (req, res) => {
        try { res.json(await tools.massCreateObjectsWithProperties(req.body.objects)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_project_structure', async (req, res) => {
        try { res.json(await tools.getProjectStructure(req.body.path, req.body.maxDepth, req.body.scriptsOnly)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_script_source', async (req, res) => {
        try { res.json(await tools.getScriptSource(req.body.instancePath)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/set_script_source', async (req, res) => {
        try { res.json(await tools.setScriptSource(req.body.instancePath, req.body.source)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_selection', async (req, res) => {
        try { res.json(await tools.getSelection()); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/set_property', async (req, res) => {
        try { res.json(await tools.setProperty(req.body.instancePath, req.body.propertyName, req.body.propertyValue)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/create_object', async (req, res) => {
        try { res.json(await tools.createObject(req.body.className, req.body.parent, req.body.name)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/delete_object', async (req, res) => {
        try { res.json(await tools.deleteObject(req.body.instancePath)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/smart_duplicate', async (req, res) => {
        try { res.json(await tools.smartDuplicate(req.body.instancePath, req.body.count, req.body.options)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/mass_duplicate', async (req, res) => {
        try { res.json(await tools.massDuplicate(req.body.duplications)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/set_calculated_property', async (req, res) => {
        try { res.json(await tools.setCalculatedProperty(req.body.paths, req.body.propertyName, req.body.formula, req.body.variables)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/set_relative_property', async (req, res) => {
        try { res.json(await tools.setRelativeProperty(req.body.paths, req.body.propertyName, req.body.operation, req.body.value, req.body.component)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/edit_script_lines', async (req, res) => {
        try { res.json(await tools.editScriptLines(req.body.instancePath, req.body.startLine, req.body.endLine, req.body.newContent)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/insert_script_lines', async (req, res) => {
        try { res.json(await tools.insertScriptLines(req.body.instancePath, req.body.afterLine, req.body.newContent)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/delete_script_lines', async (req, res) => {
        try { res.json(await tools.deleteScriptLines(req.body.instancePath, req.body.startLine, req.body.endLine)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_attribute', async (req, res) => {
        try { res.json(await tools.getAttribute(req.body.instancePath, req.body.attributeName)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/set_attribute', async (req, res) => {
        try { res.json(await tools.setAttribute(req.body.instancePath, req.body.attributeName, req.body.attributeValue, req.body.valueType)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_attributes', async (req, res) => {
        try { res.json(await tools.getAttributes(req.body.instancePath)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/delete_attribute', async (req, res) => {
        try { res.json(await tools.deleteAttribute(req.body.instancePath, req.body.attributeName)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_tags', async (req, res) => {
        try { res.json(await tools.getTags(req.body.instancePath)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/add_tag', async (req, res) => {
        try { res.json(await tools.addTag(req.body.instancePath, req.body.tagName)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/remove_tag', async (req, res) => {
        try { res.json(await tools.removeTag(req.body.instancePath, req.body.tagName)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_tagged', async (req, res) => {
        try { res.json(await tools.getTagged(req.body.tagName)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });

    // === NEW tool proxy endpoints (Phase 6) ===
    app.post('/mcp/reparent_object', async (req, res) => {
        try { res.json(await tools.reparentObject(req.body.instancePath, req.body.newParent)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/clone_object', async (req, res) => {
        try { res.json(await tools.cloneObject(req.body.instancePath, req.body.newParent, req.body.newName)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_descendants', async (req, res) => {
        try { res.json(await tools.getDescendants(req.body.instancePath, req.body.classFilter, req.body.nameFilter, req.body.maxDepth)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/batch_operations', async (req, res) => {
        try { res.json(await tools.batchOperations(req.body.operations)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/undo', async (req, res) => {
        try { res.json(await tools.undo()); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/redo', async (req, res) => {
        try { res.json(await tools.redo()); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/group_objects', async (req, res) => {
        try { res.json(await tools.groupObjects(req.body.paths, req.body.groupType, req.body.groupName)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/ungroup_objects', async (req, res) => {
        try { res.json(await tools.ungroupObjects(req.body.instancePath)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/get_bounding_box', async (req, res) => {
        try { res.json(await tools.getBoundingBox(req.body.instancePath)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/create_weld', async (req, res) => {
        try { res.json(await tools.createWeld(req.body.part0Path, req.body.part1Path)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/raycast', async (req, res) => {
        try { res.json(await tools.raycast(req.body.origin, req.body.direction, req.body.filterPaths, req.body.filterType)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/fill_terrain', async (req, res) => {
        try { res.json(await tools.fillTerrain(req.body.shape, req.body.center, req.body.size, req.body.material)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/clear_terrain', async (req, res) => {
        try { res.json(await tools.clearTerrain(req.body.center, req.body.size)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/execute_lua', async (req, res) => {
        try { res.json(await tools.executeLua(req.body.code, req.body.args)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/set_selection', async (req, res) => {
        try { res.json(await tools.setSelection(req.body.paths)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });
    app.post('/mcp/mass_reparent', async (req, res) => {
        try { res.json(await tools.massReparent(req.body.paths, req.body.newParent)); }
        catch (error) { res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' }); }
    });

    app.isPluginConnected = isPluginConnected;
    app.setMCPServerActive = setMCPServerActive;
    app.isMCPServerActive = isMCPServerActive;
    app.trackMCPActivity = trackMCPActivity;
    return app;
}
