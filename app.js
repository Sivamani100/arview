import { openDB } from 'idb';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// --- Configuration & State ---
const DB_NAME = 'ARViewDB';
const STORE_NAME = 'models';
let db;

const state = {
    currentScreen: 'library',
    models: [],
    selectedModel: null,
    isArSupported: 'xr' in navigator && 'isSessionSupported' in navigator.xr,
    loader: new GLTFLoader(),
    viewer: {
        scene: null,
        camera: null,
        renderer: null,
        controls: null,
        currentModel: null
    },
    xr: {
        session: null,
        hitTestSource: null,
        localReferenceSpace: null,
        reticle: null,
        placedModel: null,
        scale: 1,
        rotation: 0
    }
};

// --- DOM Elements (Initialized in init) ---
let elements = {};
let screens = {};

// --- Initialization ---
async function init() {
    console.log('🚀 Initializing ARView...');
    
    // Initialize Elements
    screens = {
        library: document.getElementById('library-screen'),
        detail: document.getElementById('detail-screen')
    };

    elements = {
        libraryGrid: document.getElementById('library-grid'),
        emptyState: document.getElementById('empty-state'),
        uploadModal: document.getElementById('upload-modal'),
        addBtn: document.getElementById('add-btn'),
        backBtn: document.getElementById('back-btn'),
        saveBtn: document.getElementById('save-btn'),
        cancelBtn: document.getElementById('cancel-btn'),
        fileInput: document.getElementById('file-input'),
        nameInput: document.getElementById('name-input'),
        priceInput: document.getElementById('price-input'),
        categoryInput: document.getElementById('category-input'),
        detailName: document.getElementById('detail-name'),
        detailPrice: document.getElementById('detail-price'),
        detailDims: document.getElementById('detail-dims'),
        detailCategory: document.getElementById('detail-category'),
        showArBtn: document.getElementById('show-ar-btn'),
        deleteBtn: document.getElementById('delete-btn')
    };

    // Verify critical elements
    if (!elements.addBtn) {
        console.error('❌ Critical Error: "add-btn" not found in DOM');
        return;
    }

    // Initialize DB
    try {
        db = await openDB(DB_NAME, 1, {
            upgrade(db) {
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            }
        });
    } catch (e) {
        console.error('❌ DB Error:', e);
    }

    // Load models
    await loadModels();

    // Setup Listeners
    setupEventListeners();

    // Check AR Support
    if (state.isArSupported) {
        try {
            const supported = await navigator.xr.isSessionSupported('immersive-ar');
            state.isArSupported = supported;
        } catch (e) {
            state.isArSupported = false;
        }
    }
    
    if (!state.isArSupported && !/iPhone|iPad|iPod/i.test(navigator.userAgent)) {
        elements.showArBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg> 3D PREVIEW ONLY';
    }

    renderLibrary();
    console.log('✅ App Ready');
}

// --- Navigation ---
function navigateTo(screenName, model = null) {
    Object.values(screens).forEach(s => s.classList.remove('active'));
    screens[screenName].classList.add('active');
    state.currentScreen = screenName;
    
    if (model) {
        state.selectedModel = model;
        renderDetail(model);
    }
}

// --- Model Management ---
async function loadModels() {
    if (!db) return;
    state.models = await db.getAll(STORE_NAME);
    state.models.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
}

function renderLibrary() {
    if (!elements.libraryGrid) return;
    elements.libraryGrid.innerHTML = '';
    
    if (state.models.length === 0) {
        elements.emptyState.style.display = 'block';
        return;
    }
    
    elements.emptyState.style.display = 'none';
    
    state.models.forEach(model => {
        const card = document.createElement('div');
        card.className = 'model-card';
        card.innerHTML = `
            <div class="card-preview">
                ${model.thumbnail ? `<img src="${model.thumbnail}" alt="${model.name}">` : '📦'}
            </div>
            <div class="card-info">
                <div class="card-name">${model.name}</div>
                <div class="card-price">${model.price || 'Price N/A'}</div>
            </div>
        `;
        card.addEventListener('click', () => navigateTo('detail', model));
        elements.libraryGrid.appendChild(card);
    });
}

async function renderDetail(model) {
    elements.detailName.textContent = model.name;
    elements.detailPrice.textContent = model.price || 'Price N/A';
    elements.detailCategory.textContent = model.category.toUpperCase();
    
    if (model.dimensions) {
        const { w, h, d } = model.dimensions;
        elements.detailDims.textContent = `${Math.round(w*100)} × ${Math.round(h*100)} × ${Math.round(d*100)} cm`;
    } else {
        elements.detailDims.textContent = '-- × -- × -- cm';
    }

    initViewer();
    
    const gltf = await new Promise((resolve, reject) => {
        state.loader.parse(model.modelData, '', resolve, reject);
    });
    
    if (state.viewer.currentModel) {
        state.viewer.scene.remove(state.viewer.currentModel);
    }
    
    state.viewer.currentModel = gltf.scene;
    state.viewer.scene.add(gltf.scene);
    
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    
    state.viewer.camera.position.set(center.x, center.y + maxDim, center.z + maxDim * 2);
    state.viewer.controls.target.copy(center);
    state.viewer.controls.update();
}

function initViewer() {
    if (state.viewer.renderer) return;

    const container = document.getElementById('detail-viewer');
    const width = container.clientWidth;
    const height = container.clientHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1c1c21);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(window.devicePixelRatio);
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    scene.add(new THREE.AmbientLight(0xffffff, 1));
    const dl = new THREE.DirectionalLight(0xffffff, 2);
    dl.position.set(5, 10, 7);
    scene.add(dl);

    state.viewer = { scene, camera, renderer, controls, currentModel: null };

    function animate() {
        requestAnimationFrame(animate);
        controls.update();
        renderer.render(scene, camera);
    }
    animate();

    window.addEventListener('resize', () => {
        camera.aspect = container.clientWidth / container.clientHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(container.clientWidth, container.clientHeight);
    });
}

// --- AR Logic ---
async function startAR() {
    if (!state.isArSupported) {
        if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) {
            launchIOSAR();
        } else {
            alert('WebXR AR is not supported on this device.');
        }
        return;
    }

    try {
        // ULTRA-COMPATIBLE: No required features, all optional
        const sessionOptions = {
            requiredFeatures: [],
            optionalFeatures: ['local-floor', 'hit-test', 'dom-overlay'],
        };

        // Only add dom-overlay if the element exists
        const overlay = document.getElementById('ar-overlay');
        if (overlay) {
            sessionOptions.domOverlay = { root: overlay };
        }

        const session = await navigator.xr.requestSession('immersive-ar', sessionOptions);

        state.xr.session = session;
        if (overlay) overlay.style.display = 'block';

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        renderer.xr.enabled = true;
        await renderer.xr.setSession(session);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera();
        scene.add(new THREE.AmbientLight(0xffffff, 1));
        const dl = new THREE.DirectionalLight(0xffffff, 2);
        dl.position.set(5, 10, 7);
        scene.add(dl);

        const reticle = new THREE.Mesh(
            new THREE.RingGeometry(0.1, 0.11, 32).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: 0x00f2ea })
        );
        reticle.matrixAutoUpdate = false;
        reticle.visible = false;
        scene.add(reticle);
        state.xr.reticle = reticle;

        // MULTI-LEVEL FALLBACK for Reference Space
        let localSpace = null;
        const spaces = ['local-floor', 'local', 'viewer'];
        
        for (const spaceType of spaces) {
            try {
                localSpace = await session.requestReferenceSpace(spaceType);
                console.log(`Using reference space: ${spaceType}`);
                break;
            } catch (e) {
                console.warn(`${spaceType} not supported, trying next...`);
            }
        }

        const viewerSpace = await session.requestReferenceSpace('viewer');
        let hitTestSource = null;
        
        try {
            if (session.enabledFeatures.includes('hit-test') || true) {
                hitTestSource = await session.requestHitTestSource({ space: viewerSpace });
            }
        } catch (e) {
            console.warn('Hit-test source failed');
        }

        state.xr.hitTestSource = hitTestSource;
        state.xr.localReferenceSpace = localSpace;

        session.addEventListener('end', () => {
            state.xr.session = null;
            if (overlay) overlay.style.display = 'none';
        });

        session.addEventListener('select', () => {
            if (reticle.visible) placeModel(scene, reticle.matrix);
        });

        renderer.setAnimationLoop((_, frame) => {
            if (frame && hitTestSource) {
                const results = frame.getHitTestResults(hitTestSource);
                if (results.length > 0) {
                    const pose = results[0].getPose(localSpace);
                    if (pose) {
                        reticle.visible = true;
                        reticle.matrix.fromArray(pose.transform.matrix);
                        document.getElementById('ar-hint').style.display = 'none';
                    }
                } else {
                    reticle.visible = false;
                }
            } else if (frame && !hitTestSource) {
                // Manual placement fallback
                reticle.visible = true;
                reticle.position.set(0, -0.5, -1.5); 
                reticle.updateMatrix();
                const hint = document.getElementById('ar-hint');
                if (hint) hint.textContent = 'Tap to place in front';
            }
            renderer.render(scene, camera);
        });
    } catch (e) {
        console.error(e);
        alert('AR Error: ' + e.message + '\n\nTip: Ensure "Google Play Services for AR" is updated in the Play Store.');
    }
}

async function placeModel(scene, matrix) {
    if (state.xr.placedModel) scene.remove(state.xr.placedModel);
    const gltf = await new Promise(r => state.loader.parse(state.selectedModel.modelData, '', r));
    const model = gltf.scene;
    model.matrixAutoUpdate = false;
    model.matrix.copy(matrix);
    scene.add(model);
    state.xr.placedModel = model;
    state.xr.scale = 1;
    state.xr.rotation = 0;
}

async function launchIOSAR() {
    const url = URL.createObjectURL(new Blob([state.selectedModel.modelData], { type: 'model/gltf-binary' }));
    const mv = document.createElement('model-viewer');
    mv.src = url;
    mv.ar = true;
    mv.arModes = 'quick-look';
    mv.style.display = 'none';
    document.body.appendChild(mv);
    mv.addEventListener('load', () => {
        mv.activateAR();
        setTimeout(() => { document.body.removeChild(mv); URL.revokeObjectURL(url); }, 5000);
    });
}

// --- Event Listeners ---
function setupEventListeners() {
    console.log('👂 Setting up event listeners...');
    
    // Add Button
    elements.addBtn.addEventListener('click', () => {
        console.log('➕ Add button clicked');
        elements.uploadModal.classList.add('active');
        elements.fileInput.value = '';
        elements.nameInput.value = '';
    });

    // Cancel Button
    elements.cancelBtn.addEventListener('click', () => {
        elements.uploadModal.classList.remove('active');
    });

    // Back Button
    elements.backBtn.addEventListener('click', () => {
        navigateTo('library');
    });

    // Save Button
    elements.saveBtn.addEventListener('click', handleUpload);

    // AR Button
    elements.showArBtn.addEventListener('click', startAR);
    
    // Delete Button
    elements.deleteBtn.addEventListener('click', async () => {
        if (confirm('Delete model?')) {
            await db.delete(STORE_NAME, state.selectedModel.id);
            await loadModels();
            renderLibrary();
            navigateTo('library');
        }
    });

    // AR Overlay Controls
    document.getElementById('exit-ar').addEventListener('click', () => state.xr.session?.end());
    
    document.getElementById('ar-rotate').addEventListener('click', () => {
        if (state.xr.placedModel) {
            state.xr.rotation += Math.PI / 4;
            state.xr.placedModel.rotation.y = state.xr.rotation;
        }
    });

    document.getElementById('ar-scale-plus').addEventListener('click', () => {
        if (state.xr.placedModel) {
            state.xr.scale *= 1.1;
            state.xr.placedModel.scale.setScalar(state.xr.scale);
        }
    });

    document.getElementById('ar-scale-minus').addEventListener('click', () => {
        if (state.xr.placedModel) {
            state.xr.scale *= 0.9;
            state.xr.placedModel.scale.setScalar(state.xr.scale);
        }
    });
}

async function handleUpload() {
    const file = elements.fileInput.files[0];
    const name = elements.nameInput.value;
    if (!file || !name) return alert('Please enter a name and select a file.');

    elements.saveBtn.disabled = true;
    elements.saveBtn.textContent = 'Processing...';

    try {
        const buffer = await file.arrayBuffer();
        const gltf = await new Promise((res, rej) => state.loader.parse(buffer, '', res, rej));
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = box.getSize(new THREE.Vector3());
        const thumb = await generateThumbnail(gltf.scene);

        await db.put(STORE_NAME, {
            id: crypto.randomUUID(),
            name,
            price: elements.priceInput.value,
            category: elements.categoryInput.value,
            modelData: buffer,
            thumbnail: thumb,
            dimensions: { w: size.x, h: size.y, d: size.z },
            uploadedAt: new Date().toISOString()
        });

        await loadModels();
        renderLibrary();
        elements.uploadModal.classList.remove('active');
    } catch (e) {
        alert('Upload failed: ' + e.message);
    } finally {
        elements.saveBtn.disabled = false;
        elements.saveBtn.textContent = 'SAVE TO LIBRARY';
    }
}

async function generateThumbnail(scene) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(400, 400);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    const box = new THREE.Box3().setFromObject(scene);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    const cameraZ = (maxDim / 2 / Math.tan(camera.fov * Math.PI / 360)) * 1.5;

    camera.position.set(center.x + cameraZ * 0.5, center.y + cameraZ * 0.5, center.z + cameraZ);
    camera.lookAt(center);
    scene.add(new THREE.AmbientLight(0xffffff, 1));
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL();
    renderer.dispose();
    return url;
}

// Start App
init();
