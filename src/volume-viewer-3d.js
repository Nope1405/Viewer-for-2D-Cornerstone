/**
 * 3D Volume Viewer with Crosshair functionality
 * Implements multi-planar reconstruction (MPR) for DICOM stack visualization
 * 
 * TRỌNG TÂM: Xử lý orientation (oriented/chỉnh nghiêng) để các lát cắt Axial, Sagittal, Coronal hiển thị đúng hướng thực tế.
 */


import * as cornerstone from '@cornerstonejs/core';
import * as cornerstoneTools from '@cornerstonejs/tools';
import * as cornerstoneDICOMImageLoader from '@cornerstonejs/dicom-image-loader';
import dicomParser from 'dicom-parser';

class VolumeViewer {
    /**
     * Khởi tạo các biến và gọi init()
     */
    constructor() {
        this.renderingEngine = null;
        this.volume = null;
        this.viewports = [];
        this.crosshairPosition = [0, 0, 0];
        this.viewportIds = {
            axial: 'axial-viewport',
            sagittal: 'sagittal-viewport',
            coronal: 'coronal-viewport'
        };
        this.isInitialized = false;
        this.init();
    }

    /**
     * Khởi tạo Cornerstone core, tools, rendering engine, viewport, tool group, event listeners
     */
    async init() {
        try {
            await cornerstone.init();
            await cornerstoneTools.init();

            // Thêm các tool cần thiết cho MPR
            cornerstoneTools.addTool(cornerstoneTools.CrosshairsTool);
            cornerstoneTools.addTool(cornerstoneTools.StackScrollTool);
            cornerstoneTools.addTool(cornerstoneTools.ZoomTool);
            cornerstoneTools.addTool(cornerstoneTools.PanTool); // Thêm PanTool

            // Tạo rendering engine
            this.renderingEngine = new cornerstone.RenderingEngine('mprRenderingEngine');
            this.createViewportElements();
            this.setupViewports(); // Khởi tạo viewport mặc định (orientation sẽ được cập nhật khi loadVolume)
            this.setupTools();
            this.setupEventListeners();
            this.isInitialized = true;
        } catch (e) {
            console.error('Failed to initialize VolumeViewer:', e);
        }
    }

    /**
     * Lấy các phần tử viewport đã có sẵn trong DOM
     */
    createViewportElements() {
        // Không tạo động nữa, chỉ lấy các phần tử đã có sẵn trong index.html
    }

    /**
     * Khởi tạo các viewport MPR (axial, sagittal, coronal)
     * Nếu truyền orientationFromDicom (mảng 6 số), sẽ dùng để định hướng lại các viewport.
     * 
     * TRỌNG TÂM: Xử lý orientation DICOM cho các viewport.
     * Đặc biệt: ĐẢO DẤU colCosines cho Axial để tránh bị ngược chiều khi di chuyển crosshair.
     */
    setupViewports(orientationFromDicom = null) {
        let axialOrient = cornerstone.Enums.OrientationAxis.AXIAL;
        let sagittalOrient = cornerstone.Enums.OrientationAxis.SAGITTAL;
        let coronalOrient = cornerstone.Enums.OrientationAxis.CORONAL;

        if (orientationFromDicom && orientationFromDicom.length === 6) {
            const rowCosines = [orientationFromDicom[0], orientationFromDicom[1], orientationFromDicom[2]];
            const colCosines = [orientationFromDicom[3], orientationFromDicom[4], orientationFromDicom[5]];
            // Normal vector = cross(row, col)
            const normal = [
                rowCosines[1]*colCosines[2] - rowCosines[2]*colCosines[1],
                rowCosines[2]*colCosines[0] - rowCosines[0]*colCosines[2],
                rowCosines[0]*colCosines[1] - rowCosines[1]*colCosines[0]
            ];

            // ĐẢO DẤU colCosines cho Axial để fix ngược chiều khi kéo crosshair ngang
            const flippedColCosines = colCosines.map(v => -v);

            axialOrient = { viewUp: flippedColCosines, viewPlaneNormal: normal };
            sagittalOrient = { viewUp: normal, viewPlaneNormal: rowCosines };
            coronalOrient = { viewUp: normal, viewPlaneNormal: colCosines };
        }

        // Khởi tạo các viewport với orientation đã tính toán
        const specs = [
            {
                viewportId: this.viewportIds.axial,
                type: cornerstone.Enums.ViewportType.ORTHOGRAPHIC,
                element: document.getElementById('axial-viewport'),
                defaultOptions: { orientation: axialOrient }
            },
            {
                viewportId: this.viewportIds.sagittal,
                type: cornerstone.Enums.ViewportType.ORTHOGRAPHIC,
                element: document.getElementById('sagittal-viewport'),
                defaultOptions: { orientation: sagittalOrient }
            },
            {
                viewportId: this.viewportIds.coronal,
                type: cornerstone.Enums.ViewportType.ORTHOGRAPHIC,
                element: document.getElementById('coronal-viewport'),
                defaultOptions: { orientation: coronalOrient }
            }
        ];
        this.renderingEngine.setViewports(specs);
        this.viewports = [
            this.renderingEngine.getViewport(this.viewportIds.axial),
            this.renderingEngine.getViewport(this.viewportIds.sagittal),
            this.renderingEngine.getViewport(this.viewportIds.coronal)
        ];
    }

    /**
     * Khởi tạo tool group và gán tool cho các viewport
     * Đảm bảo không tạo lại group nếu đã tồn tại, chỉ add lại viewport vào group
     */
    setupTools() {
        let group = cornerstoneTools.ToolGroupManager.getToolGroup('crosshairGroup');
        if (!group) {
            group = cornerstoneTools.ToolGroupManager.createToolGroup('crosshairGroup');
            group.addTool(cornerstoneTools.CrosshairsTool.toolName);
            group.addTool(cornerstoneTools.StackScrollTool.toolName);
            group.addTool(cornerstoneTools.ZoomTool.toolName);
            group.addTool(cornerstoneTools.PanTool.toolName); // Thêm PanTool
            
            group.setToolActive(cornerstoneTools.CrosshairsTool.toolName, {
                bindings: [{ mouseButton: cornerstoneTools.Enums.MouseBindings.Primary }]
            });
            group.setToolPassive(cornerstoneTools.StackScrollTool.toolName);
            group.setToolPassive(cornerstoneTools.ZoomTool.toolName);
            group.setToolPassive(cornerstoneTools.PanTool.toolName); // Set PanTool passive
        }
        // Luôn add lại viewport vào group (sau khi setupViewports)
        Object.values(this.viewportIds).forEach(id => {
            group.addViewport(id, 'mprRenderingEngine');
        });
    }

    /**
     * Gắn event listener cho crosshair và các nút UI
     */
    setupEventListeners() {
        cornerstone.eventTarget.addEventListener(
            cornerstoneTools.Enums.Events.CROSSHAIRS_MOVED,
            this.handleCrosshairMoved.bind(this)
        );

        // Tool mode buttons
        const crosshairBtn = document.getElementById('crosshair-mode-btn');
        const scrollBtn = document.getElementById('scroll-mode-btn');
        const zoomBtn = document.getElementById('zoom-mode-btn'); // Thêm
        const panBtn = document.getElementById('pan-mode-btn'); // Thêm
        const zoomSlider = document.getElementById('zoom-level');
        const resetViewBtn = document.getElementById('reset-camera');

        if (crosshairBtn) {
            crosshairBtn.addEventListener('click', () => this.setActiveTool('crosshair'));
        }
        if (scrollBtn) {
            scrollBtn.addEventListener('click', () => this.setActiveTool('scroll'));
        }
        if (zoomBtn) { // Thêm
            zoomBtn.addEventListener('click', () => this.setActiveTool('zoom'));
        }
        if (panBtn) { // Thêm
            panBtn.addEventListener('click', () => this.setActiveTool('pan'));
        }
        // Zoom slider
        if (zoomSlider) {
            zoomSlider.addEventListener('input', (e) => {
                const value = parseInt(e.target.value, 10) / 100;
                this.setZoom(value);
            });
        }
        // Reset view
        if (resetViewBtn) {
            resetViewBtn.addEventListener('click', () => this.resetView());
        }
    }

    /**
     * Load volume từ imageStack (mảng các DICOM slice đã load)
     * Đây là nơi lấy orientation từ DICOM và truyền vào setupViewports để hiển thị đúng hướng
     */
    async loadVolume(imageStack) {
        if (!imageStack || imageStack.length === 0) throw new Error('No DICOM slices');
        const imageIds = imageStack.map(item => item.imageId);
        const volumeId = 'mprVolume';

        // Lấy orientation từ slice đầu tiên (nếu có)
        const iop = imageStack[0]?.metadata?.imageOrientationPatient;
        // Log để debug orientation
        console.log('imageOrientationPatient:', iop);

        // Sử dụng createAndCacheVolume để Cornerstone3D tự load pixel từ imageIds
        const volume = await cornerstone.volumeLoader.createAndCacheVolume(volumeId, { imageIds });
        this.volume = volume;
        await volume.load();

        // Truyền orientation vào setupViewports để viewport hiển thị đúng hướng
        this.setupViewports(iop);

        // Gắn lại tool group và event listener cho các viewport mới
        this.setupTools();
        this.setupEventListeners();

        await this.setVolumeOnViewports(volumeId);
        this.setCrosshairToCenter();
        this.renderViewports();
        return true;
    }

    /**
     * Đặt tool đang active (crosshair hoặc scroll)
     */
    setActiveTool(toolName) {
        const group = cornerstoneTools.ToolGroupManager.getToolGroup('crosshairGroup');
        if (!group) return;
        
        // Deactivate all tools first
        group.setToolPassive(cornerstoneTools.CrosshairsTool.toolName);
        group.setToolPassive(cornerstoneTools.StackScrollTool.toolName);
        group.setToolPassive(cornerstoneTools.ZoomTool.toolName); // Thêm
        group.setToolPassive(cornerstoneTools.PanTool.toolName); // Thêm
        
        // Activate the selected tool
        if (toolName === 'crosshair') {
            group.setToolActive(cornerstoneTools.CrosshairsTool.toolName, {
                bindings: [{ mouseButton: cornerstoneTools.Enums.MouseBindings.Primary }]
            });
        } else if (toolName === 'scroll') {
            group.setToolActive(cornerstoneTools.StackScrollTool.toolName, {
                bindings: [{ mouseButton: cornerstoneTools.Enums.MouseBindings.Primary }]
            });
        } else if (toolName === 'zoom') { // Thêm
            group.setToolActive(cornerstoneTools.ZoomTool.toolName, {
                bindings: [{ mouseButton: cornerstoneTools.Enums.MouseBindings.Primary }]
            });
        } else if (toolName === 'pan') { // Thêm
            group.setToolActive(cornerstoneTools.PanTool.toolName, {
                bindings: [{ mouseButton: cornerstoneTools.Enums.MouseBindings.Primary }]
            });
        }
        this.updateToolButtons(toolName);
    }

    /**
     * Cập nhật trạng thái nút UI cho tool
     */
    updateToolButtons(activeTool) {
        const crosshairBtn = document.getElementById('crosshair-mode-btn');
        const scrollBtn = document.getElementById('scroll-mode-btn');
        const zoomBtn = document.getElementById('zoom-mode-btn'); // Thêm
        const panBtn = document.getElementById('pan-mode-btn'); // Thêm
        
        if (crosshairBtn) crosshairBtn.classList.toggle('active', activeTool === 'crosshair');
        if (scrollBtn) scrollBtn.classList.toggle('active', activeTool === 'scroll');
        if (zoomBtn) zoomBtn.classList.toggle('active', activeTool === 'zoom'); // Thêm
        if (panBtn) panBtn.classList.toggle('active', activeTool === 'pan'); // Thêm
    }

    /**
     * Gán volume cho các viewport
     */
    async setVolumeOnViewports(volumeId) {
        await Promise.all(this.viewports.map(async (vp) => {
            await vp.setVolumes([{ volumeId }]);
        }));
    }

    /**
     * Đặt crosshair về giữa volume
     */
    setCrosshairToCenter() {
        if (!this.volume) return;
        const { dimensions } = this.volume;
        const center = [
            Math.floor(dimensions[0] / 2),
            Math.floor(dimensions[1] / 2),
            Math.floor(dimensions[2] / 2)
        ];
        this.crosshairPosition = center;
        this.updateCrosshairPosition(center);
    }

    /**
     * Cập nhật vị trí crosshair trên UI
     */
    updateCrosshairPosition(position) {
        this.crosshairPosition = position;
        const coordsElement = document.getElementById('crosshair-coords');
        if (coordsElement) {
            coordsElement.textContent = `Position: (${position[0]}, ${position[1]}, ${position[2]})`;
        }
        const crosshairPosElement = document.getElementById('crosshair-position');
        if (crosshairPosElement) {
            crosshairPosElement.textContent = `${position[0]}, ${position[1]}, ${position[2]}`;
        }
    }

    /**
     * Hiển thị giá trị pixel tại vị trí crosshair
     */
    updatePixelValue(position) {
        if (!this.volume) return;
        try {
            const pixelValue = this.volume.getScalarDataAtIJK(position);
            const pixelElement = document.getElementById('pixel-value');
            if (pixelElement) pixelElement.textContent = `Pixel Value: ${pixelValue}`;
        } catch (e) {
            // ignore
        }
    }

    /**
     * Xử lý sự kiện khi crosshair di chuyển
     */
    handleCrosshairMoved(event) {
        const { position } = event.detail;
        this.updateCrosshairPosition(position);
    }

    /**
     * Hiển thị thông tin slice hiện tại trên UI
     */
    updateSliceInfo(position) {
        if (!this.volume) return;
        const { dimensions } = this.volume;
        const sliceElement = document.getElementById('slice-info');
        if (sliceElement) {
            const axialSlice = position[2] + 1;
            const sagittalSlice = position[0] + 1;
            const coronalSlice = position[1] + 1;
            sliceElement.innerHTML = `
                Axial: ${axialSlice}/${dimensions[2]}<br>
                Sagittal: ${sagittalSlice}/${dimensions[0]}<br>
                Coronal: ${coronalSlice}/${dimensions[1]}
            `;
        }
    }

    /**
     * Render lại tất cả viewport
     */
    renderViewports() {
        this.renderingEngine.renderViewports(Object.values(this.viewportIds));
    }

    /**
     * Reset lại view về mặc định (crosshair, zoom, window/level, slice)
     */
    resetView() {
        this.setCrosshairToCenter();
        this.setZoom(1);
        if (this.viewports && this.viewports.length) {
            this.viewports.forEach(vp => {
                if (vp.setProperties) {
                    vp.setProperties({ windowCenter: 50, windowWidth: 400 });
                }
            });
        }
        if (this.viewports && this.viewports.length) {
            this.viewports.forEach(vp => {
                if (vp.setSlice) {
                    vp.setSlice(0);
                }
            });
        }
        const zoomSlider = document.getElementById('zoom-level');
        const zoomValue = document.getElementById('zoom-level-value');
        if (zoomSlider) zoomSlider.value = 100;
        if (zoomValue) zoomValue.textContent = '100%';
        const windowCenterSlider = document.getElementById('window-center');
        const windowWidthSlider = document.getElementById('window-width');
        const windowCenterValue = document.getElementById('window-center-value');
        const windowWidthValue = document.getElementById('window-width-value');
        if (windowCenterSlider) windowCenterSlider.value = 50;
        if (windowWidthSlider) windowWidthSlider.value = 400;
        if (windowCenterValue) windowCenterValue.textContent = 50;
        if (windowWidthValue) windowWidthValue.textContent = 400;
        this.renderViewports();
    }

    /**
     * Đặt zoom cho tất cả viewport và cập nhật UI
     */
    setZoom(zoomValue) {
        this.viewports.forEach(vp => {
            if (vp.setZoom) vp.setZoom(zoomValue);
        });
        const zoomValueSpan = document.getElementById('zoom-level-value');
        if (zoomValueSpan) zoomValueSpan.textContent = Math.round(zoomValue * 100) + '%';
        this.renderViewports();
    }

    /**
     * Hủy rendering engine và event listener khi không dùng nữa
     */
    destroy() {
        if (this.renderingEngine) {
            this.renderingEngine.destroy();
        }
        cornerstone.eventTarget.removeEventListener(
            cornerstoneTools.Enums.Events.CROSSHAIRS_MOVED,
            this.handleCrosshairMoved.bind(this)
        );
    }
}

export default VolumeViewer;
