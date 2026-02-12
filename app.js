// CONFIGURATION 
const CONFIG = {
  DB_NAME: 'HealthReportDB',
  DB_VERSION: 2,
  STORE_NAME: 'reports',
  MAX_FILE_SIZE: 5 * 1024 * 1024, // 5MB
  ALLOWED_FILE_TYPES: {
    PDF: 'application/pdf',
    JPEG: 'image/jpeg',
    JPG: 'image/jpg',
    PNG: 'image/png',
    GIF: 'image/gif',
    WEBP: 'image/webp'
  },
  TOAST_DURATION: 4000,
  MAX_REPORT_NAME_LENGTH: 100,
  MAX_NOTES_LENGTH: 500,
  DATE_FORMAT_OPTIONS: { year: 'numeric', month: 'short', day: 'numeric' }
};

// STATE 

let db = null;
let allReports = [];
let currentView = 'grid';
let currentSort = 'newest';
let pendingDeleteId = null;
let selectedFiles = []; // Array to store multiple selected files
const activeToasts = new Map();

// DOM ELEMENTS 

const elements = {
  // Form
  uploadForm: document.getElementById('uploadForm'),
  reportName: document.getElementById('reportName'),
  category: document.getElementById('category'),
  doctor: document.getElementById('doctor'),
  hospital: document.getElementById('hospital'),
  reportDate: document.getElementById('reportDate'),
  notes: document.getElementById('notes'),
  notesCount: document.getElementById('notesCount'),
  pdfFile: document.getElementById('pdfFile'),
  dropArea: document.getElementById('dropArea'),
  filePreview: document.getElementById('filePreview'),
  fileName: document.getElementById('fileName'),
  fileSize: document.getElementById('fileSize'),
  removeFile: document.getElementById('removeFile'),
  uploadBtn: document.getElementById('uploadBtn'),
  resetBtn: document.getElementById('resetBtn'),
  
  // Filters
  searchInput: document.getElementById('searchInput'),
  clearSearch: document.getElementById('clearSearch'),
  filterCategory: document.getElementById('filterCategory'),
  filterDate: document.getElementById('filterDate'),
  clearFilters: document.getElementById('clearFilters'),
  sortBy: document.getElementById('sortBy'),
  
  // Reports
  reportList: document.getElementById('reportList'),
  gridView: document.getElementById('gridView'),
  listView: document.getElementById('listView'),
  loadingState: document.getElementById('loadingState'),
  emptyState: document.getElementById('emptyState'),
  
  // Dashboard
  totalReports: document.getElementById('totalReports'),
  lastUpload: document.getElementById('lastUpload'),
  categoryStats: document.getElementById('categoryStats'),
  
  // Modals
  previewModal: document.getElementById('previewModal'),
  previewFrame: document.getElementById('previewFrame'),
  closeModal: document.getElementById('closeModal'),
  deleteModal: document.getElementById('deleteModal'),
  deleteReportName: document.getElementById('deleteReportName'),
  confirmDelete: document.getElementById('confirmDelete'),
  cancelDelete: document.getElementById('cancelDelete'),
  
  // Toast
  toastContainer: document.getElementById('toastContainer'),
  
  // Loading
  loadingOverlay: document.getElementById('loadingOverlay')
};

// TOAST NOTIFICATIONS
const TOAST_ICONS = {
  info: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
    <circle cx="12" cy="12" r="10"></circle>
    <line x1="12" y1="16" x2="12" y2="12"></line>
    <line x1="12" y1="8" x2="12.01" y2="8"></line>
  </svg>`,
  success: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
    <polyline points="22 4 12 14.01 9 11.01"></polyline>
  </svg>`,
  error: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
    <circle cx="12" cy="12" r="10"></circle>
    <line x1="15" y1="9" x2="9" y2="15"></line>
    <line x1="9" y1="9" x2="15" y2="15"></line>
  </svg>`,
  warning: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
    <line x1="12" y1="9" x2="12" y2="13"></line>
    <line x1="12" y1="17" x2="12.01" y2="17"></line>
  </svg>`
};

function showToast(title, message = '', type = 'info', duration = CONFIG.TOAST_DURATION) {
  const id = `toast-${Date.now()}-${Math.random()}`;
  
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.setAttribute('role', 'alert');
  toast.setAttribute('aria-live', 'polite');
  
  toast.innerHTML = `
    ${TOAST_ICONS[type] || TOAST_ICONS.info}
    <div class="toast-content">
      <div class="toast-title">${escapeHtml(title)}</div>
      ${message ? `<div class="toast-message">${escapeHtml(message)}</div>` : ''}
    </div>
  `;
  
  elements.toastContainer.appendChild(toast);
  activeToasts.set(id, toast);
  
  // Auto remove
  const timeoutId = setTimeout(() => removeToast(id), duration);
  
  // Click to dismiss
  toast.addEventListener('click', () => {
    clearTimeout(timeoutId);
    removeToast(id);
  });
  
  return id;
}

function removeToast(id) {
  const toast = activeToasts.get(id);
  if (!toast) return;
  
  toast.style.animation = 'slideInRight 0.2s ease reverse';
  setTimeout(() => {
    toast.remove();
    activeToasts.delete(id);
  }, 200);
}

// DATABASE OPERATIONS **
function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(CONFIG.DB_NAME, CONFIG.DB_VERSION);
    
    request.onerror = () => {
      console.error('IndexedDB error:', request.error);
      reject(new Error('Failed to open database'));
    };
    
    request.onblocked = () => {
      console.warn('Database upgrade blocked');
      showToast('Database Upgrade Required', 'Please close all other tabs with this app', 'warning');
    };
    
    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      
      // Create object store if it doesn't exist
      if (!database.objectStoreNames.contains(CONFIG.STORE_NAME)) {
        const objectStore = database.createObjectStore(CONFIG.STORE_NAME, {
          keyPath: 'id',
          autoIncrement: true
        });
        
        // Create indexes for efficient querying
        objectStore.createIndex('name', 'name', { unique: false });
        objectStore.createIndex('category', 'category', { unique: false });
        objectStore.createIndex('reportDate', 'reportDate', { unique: false });
        objectStore.createIndex('uploadDate', 'uploadDate', { unique: false });
      }
    };
    
    request.onsuccess = (event) => {
      db = event.target.result;
      
      // Handle database errors and version changes
      db.onerror = (event) => {
        console.error('Database error:', event.target.error);
      };
      
      db.onversionchange = () => {
        db.close();
        showToast('App Update Available', 'Please refresh the page', 'info');
      };
      
      resolve();
    };
  });
}

function addReport(data) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error('Database not initialized'));
      return;
    }
    
    try {
      const transaction = db.transaction([CONFIG.STORE_NAME], 'readwrite');
      const objectStore = transaction.objectStore(CONFIG.STORE_NAME);
      const request = objectStore.add(data);
      
      request.onsuccess = () => {
        resolve(request.result);
      };
      
      request.onerror = () => {
        console.error('Add report error:', request.error);
        reject(new Error('Failed to save report'));
      };
      
      transaction.onerror = () => {
        console.error('Transaction error:', transaction.error);
        reject(new Error('Database transaction failed'));
      };
      
    } catch (error) {
      console.error('Add report exception:', error);
      reject(error);
    }
  });
}

function getAllReports() {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error('Database not initialized'));
      return;
    }
    
    try {
      const transaction = db.transaction([CONFIG.STORE_NAME], 'readonly');
      const objectStore = transaction.objectStore(CONFIG.STORE_NAME);
      const request = objectStore.getAll();
      
      request.onsuccess = () => {
        resolve(request.result || []);
      };
      
      request.onerror = () => {
        console.error('Get reports error:', request.error);
        reject(new Error('Failed to fetch reports'));
      };
      
    } catch (error) {
      console.error('Get reports exception:', error);
      reject(error);
    }
  });
}

function deleteReport(id) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error('Database not initialized'));
      return;
    }
    
    try {
      const transaction = db.transaction([CONFIG.STORE_NAME], 'readwrite');
      const objectStore = transaction.objectStore(CONFIG.STORE_NAME);
      const request = objectStore.delete(id);
      
      request.onsuccess = () => {
        resolve();
      };
      
      request.onerror = () => {
        console.error('Delete report error:', request.error);
        reject(new Error('Failed to delete report'));
      };
      
    } catch (error) {
      console.error('Delete report exception:', error);
      reject(error);
    }
  });
}

// VALIDATION

function sanitizeInput(input) {
  if (typeof input !== 'string') return '';
  return input.trim().replace(/\s+/g, ' ');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function isImageFile(file) {
  return file && file.type.startsWith('image/');
}

function isPDFFile(file) {
  return file && file.type === 'application/pdf';
}

function getFileType(file) {
  if (isPDFFile(file)) return 'PDF';
  if (isImageFile(file)) return 'Image';
  return 'Unknown';
}

function getFileExtension(file) {
  if (!file || !file.type) return 'pdf'; // default fallback
  
  const mimeToExt = {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp'
  };
  
  return mimeToExt[file.type] || 'pdf';
}

function isAllowedFileType(file) {
  if (!file) return false;
  const allowedTypes = Object.values(CONFIG.ALLOWED_FILE_TYPES);
  return allowedTypes.includes(file.type);
}

function validateFile(file) {
  const errors = [];
  
  if (!file) {
    errors.push('Please select a file');
    return errors;
  }
  
  if (!isAllowedFileType(file)) {
    errors.push(`"${file.name}" is not a supported file type. Only PDF and image files (JPEG, PNG, GIF, WebP) are allowed.`);
  }
  
  if (file.size > CONFIG.MAX_FILE_SIZE) {
    const maxSizeMB = CONFIG.MAX_FILE_SIZE / (1024 * 1024);
    errors.push(`"${file.name}" exceeds ${maxSizeMB}MB limit (${formatFileSize(file.size)})`);
  }
  
  if (file.size === 0) {
    errors.push(`"${file.name}" is empty`);
  }
  
  return errors;
}

function validateFiles(files) {
  const allErrors = [];
  
  if (!files || files.length === 0) {
    allErrors.push('Please select at least one file');
    return allErrors;
  }
  
  // Validate each file individually
  for (let i = 0; i < files.length; i++) {
    const fileErrors = validateFile(files[i]);
    allErrors.push(...fileErrors);
  }
  
  return allErrors;
}

function validateFormData(data) {
  const errors = {};
  
  // Required field validation
  if (!data.name || data.name.length === 0) {
    errors.reportName = 'Report name is required';
  } else if (data.name.length > CONFIG.MAX_REPORT_NAME_LENGTH) {
    errors.reportName = `Report name must not exceed ${CONFIG.MAX_REPORT_NAME_LENGTH} characters`;
  }
  
  if (!data.category) {
    errors.category = 'Category is required';
  }
  
  if (!data.doctor || data.doctor.length === 0) {
    errors.doctor = 'Doctor name is required';
  } else if (data.doctor.length > CONFIG.MAX_REPORT_NAME_LENGTH) {
    errors.doctor = `Doctor name must not exceed ${CONFIG.MAX_REPORT_NAME_LENGTH} characters`;
  }
  
  if (!data.hospital || data.hospital.length === 0) {
    errors.hospital = 'Hospital/Clinic name is required';
  } else if (data.hospital.length > 150) {
    errors.hospital = 'Hospital name is too long';
  }
  
  if (!data.reportDate) {
    errors.reportDate = 'Report date is required';
  } else {
    const reportDate = new Date(data.reportDate);
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    
    if (reportDate > today) {
      errors.reportDate = 'Report date cannot be in the future';
    }
    
    // Check for unreasonably old dates (more than 100 years ago)
    const minDate = new Date();
    minDate.setFullYear(minDate.getFullYear() - 100);
    if (reportDate < minDate) {
      errors.reportDate = 'Report date is too far in the past';
    }
  }
  
  if (data.notes && data.notes.length > CONFIG.MAX_NOTES_LENGTH) {
    errors.notes = `Notes must not exceed ${CONFIG.MAX_NOTES_LENGTH} characters`;
  }
  
  return errors;
}

function showFormErrors(errors) {
  // Clear all previous errors
  document.querySelectorAll('.error-message').forEach(el => {
    el.textContent = '';
    el.closest('.form-group')?.classList.remove('error');
  });
  
  // Show new errors
  Object.entries(errors).forEach(([field, message]) => {
    const errorElement = document.getElementById(`${field}Error`);
    if (errorElement) {
      errorElement.textContent = message;
      errorElement.closest('.form-group')?.classList.add('error');
    }
  });
  
  // Focus first error field
  const firstErrorField = Object.keys(errors)[0];
  if (firstErrorField) {
    const field = document.getElementById(firstErrorField);
    field?.focus();
  }
}

function clearFormErrors() {
  document.querySelectorAll('.error-message').forEach(el => {
    el.textContent = '';
    el.closest('.form-group')?.classList.remove('error');
  });
}

function isDuplicate(newReport, existingReports) {
  return existingReports.some(report => {
    const isSameName = report.name.toLowerCase() === newReport.name.toLowerCase();
    const isSameDate = report.reportDate === newReport.reportDate;
    const isSameSize = report.file && newReport.file && report.file.size === newReport.file.size;
    
    return isSameName && isSameDate && isSameSize;
  });
}

// FILE HANDLING **

function formatFileSize(bytes) {
  if (bytes === 0) return '0 Bytes';
  
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
}

function updateFilePreview(files) {
  if (!files || files.length === 0) {
    elements.filePreview.classList.add('hidden');
    return;
  }
  
  // Store files globally
  selectedFiles = Array.from(files);
  
  // Calculate total size
  const totalSize = selectedFiles.reduce((sum, file) => sum + file.size, 0);
  
  // Display file info
  if (selectedFiles.length === 1) {
    elements.fileName.textContent = selectedFiles[0].name;
    elements.fileSize.textContent = formatFileSize(selectedFiles[0].size);
  } else {
    elements.fileName.textContent = `${selectedFiles.length} files selected`;
    elements.fileSize.textContent = `Total: ${formatFileSize(totalSize)}`;
  }
  
  elements.filePreview.classList.remove('hidden');
  elements.dropArea.style.display = 'none';
}

function clearFilePreview() {
  elements.pdfFile.value = '';
  selectedFiles = [];
  elements.filePreview.classList.add('hidden');
  elements.dropArea.style.display = 'block';
  
  const errorElement = document.getElementById('pdfFileError');
  if (errorElement) {
    errorElement.textContent = '';
  }
}

// FORM HANDLING * 

async function handleFormSubmit(event) {
  event.preventDefault();
  
  clearFormErrors();
  
  const files = selectedFiles.length > 0 ? selectedFiles : Array.from(elements.pdfFile.files);
  
  // Collect form data (same for all files)
  const baseFormData = {
    name: sanitizeInput(elements.reportName.value),
    category: elements.category.value,
    doctor: sanitizeInput(elements.doctor.value),
    hospital: sanitizeInput(elements.hospital.value),
    reportDate: elements.reportDate.value,
    notes: sanitizeInput(elements.notes.value),
  };
  
  // Validate base form data (without file)
  const formErrors = validateFormData(baseFormData);
  
  // Validate all files
  const fileErrors = validateFiles(files);
  if (fileErrors.length > 0) {
    formErrors.pdfFile = fileErrors.join('; ');
  }
  
  // Show errors if any
  if (Object.keys(formErrors).length > 0) {
    showFormErrors(formErrors);
    showToast('Validation Error', 'Please fix the errors and try again', 'error');
    return;
  }
  
  try {
    const existingReports = await getAllReports();
    
    // Show loading state
    elements.uploadBtn.classList.add('loading');
    elements.uploadBtn.disabled = true;
    
    let successCount = 0;
    let duplicateCount = 0;
    let errorCount = 0;
    
    // Upload each file
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      
      // Create report data for this file
      const reportData = {
        ...baseFormData,
        name: files.length > 1 ? `${baseFormData.name} (${i + 1})` : baseFormData.name,
        uploadDate: new Date().toISOString(),
        file: file
      };
      
      // Check for duplicates
      if (isDuplicate(reportData, existingReports)) {
        duplicateCount++;
        continue;
      }
      
      try {
        // Add report to database
        await addReport(reportData);
        successCount++;
        // Add to existing reports to check subsequent files
        existingReports.push(reportData);
      } catch (error) {
        console.error(`Failed to upload ${file.name}:`, error);
        errorCount++;
      }
    }
    
    // Show appropriate message based on results
    if (successCount > 0) {
      const message = files.length === 1 
        ? 'Report uploaded successfully' 
        : `${successCount} of ${files.length} reports uploaded successfully`;
      showToast('Success', message, 'success');
    }
    
    if (duplicateCount > 0) {
      showToast('Duplicates Skipped', `${duplicateCount} duplicate ${duplicateCount === 1 ? 'report' : 'reports'} skipped`, 'warning');
    }
    
    if (errorCount > 0) {
      showToast('Upload Errors', `${errorCount} ${errorCount === 1 ? 'report' : 'reports'} failed to upload`, 'error');
    }
    
    if (successCount > 0) {
      resetForm();
      await loadReports();
    }
    
  } catch (error) {
    console.error('Upload error:', error);
    showToast('Upload Failed', error.message || 'An error occurred while uploading', 'error');
  } finally {
    elements.uploadBtn.classList.remove('loading');
    elements.uploadBtn.disabled = false;
  }
}

function resetForm() {
  elements.uploadForm.reset();
  clearFormErrors();
  clearFilePreview();
  updateNotesCount();
}

function updateNotesCount() {
  const count = elements.notes.value.length;
  elements.notesCount.textContent = count;
  
  if (count > CONFIG.MAX_NOTES_LENGTH * 0.9) {
    elements.notesCount.style.color = 'var(--danger)';
  } else {
    elements.notesCount.style.color = 'var(--text-light)';
  }
}

// DRAG AND DROP 

function setupDragAndDrop() {
  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    elements.dropArea.addEventListener(eventName, preventDefaults, false);
  });
  
  function preventDefaults(e) {
    e.preventDefault();
    e.stopPropagation();
  }
  
  ['dragenter', 'dragover'].forEach(eventName => {
    elements.dropArea.addEventListener(eventName, () => {
      elements.dropArea.classList.add('drag-over');
    });
  });
  
  ['dragleave', 'drop'].forEach(eventName => {
    elements.dropArea.addEventListener(eventName, () => {
      elements.dropArea.classList.remove('drag-over');
    });
  });
  
  elements.dropArea.addEventListener('drop', (e) => {
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      elements.pdfFile.files = files;
      updateFilePreview(files[0]);
    }
  });
  
  // Click to browse
  elements.dropArea.addEventListener('click', () => {
    elements.pdfFile.click();
  });
  
  // Keyboard support
  elements.dropArea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      elements.pdfFile.click();
    }
  });
}

// REPORTS DISPLAY 
async function loadReports() {
  try {
    elements.loadingState.classList.remove('hidden');
    elements.reportList.innerHTML = '';
    elements.emptyState.classList.add('hidden');
    
    allReports = await getAllReports();
    
    applyFiltersAndSort();
    updateDashboard();
    
  } catch (error) {
    console.error('Load reports error:', error);
    showToast('Error', 'Failed to load reports', 'error');
    elements.emptyState.classList.remove('hidden');
  } finally {
    elements.loadingState.classList.add('hidden');
  }
}

function applyFiltersAndSort() {
  const searchTerm = elements.searchInput.value.toLowerCase().trim();
  const categoryFilter = elements.filterCategory.value;
  const dateFilter = elements.filterDate.value;
  
  let filtered = allReports.filter(report => {
    // Search filter
    const matchesSearch = !searchTerm || 
      report.name.toLowerCase().includes(searchTerm) ||
      report.doctor.toLowerCase().includes(searchTerm) ||
      report.hospital.toLowerCase().includes(searchTerm) ||
      (report.notes && report.notes.toLowerCase().includes(searchTerm));
    
    // Category filter
    const matchesCategory = !categoryFilter || report.category === categoryFilter;
    
    // Date filter
    const matchesDate = !dateFilter || report.reportDate === dateFilter;
    
    return matchesSearch && matchesCategory && matchesDate;
  });
  
  // Apply sorting
  filtered = sortReports(filtered, currentSort);
  
  renderReports(filtered);
  
  // Update clear search button visibility
  if (searchTerm) {
    elements.clearSearch.classList.remove('hidden');
  } else {
    elements.clearSearch.classList.add('hidden');
  }
}

function sortReports(reports, sortType) {
  const sorted = [...reports];
  
  switch (sortType) {
    case 'newest':
      sorted.sort((a, b) => new Date(b.uploadDate) - new Date(a.uploadDate));
      break;
    case 'oldest':
      sorted.sort((a, b) => new Date(a.uploadDate) - new Date(b.uploadDate));
      break;
    case 'name-asc':
      sorted.sort((a, b) => a.name.localeCompare(b.name));
      break;
    case 'name-desc':
      sorted.sort((a, b) => b.name.localeCompare(a.name));
      break;
  }
  
  return sorted;
}

function renderReports(reports) {
  elements.reportList.innerHTML = '';
  
  if (reports.length === 0) {
    elements.emptyState.classList.remove('hidden');
    return;
  }
  
  elements.emptyState.classList.add('hidden');
  
  reports.forEach(report => {
    const card = createReportCard(report);
    elements.reportList.appendChild(card);
  });
}

function createReportCard(report) {
  const card = document.createElement('div');
  card.className = 'report-card';
  card.setAttribute('role', 'listitem');
  
  const reportDate = new Date(report.reportDate).toLocaleDateString('en-US', CONFIG.DATE_FORMAT_OPTIONS);
  const uploadDate = new Date(report.uploadDate).toLocaleDateString('en-US', CONFIG.DATE_FORMAT_OPTIONS);
  
  // Determine file type icon and color
  const fileType = getFileType(report.file);
  const fileIcon = isPDFFile(report.file) 
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
        <polyline points="14 2 14 8 20 8"></polyline>
        <line x1="16" y1="13" x2="8" y2="13"></line>
        <line x1="16" y1="17" x2="8" y2="17"></line>
      </svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
        <circle cx="8.5" cy="8.5" r="1.5"></circle>
        <polyline points="21 15 16 10 5 21"></polyline>
      </svg>`;
  
  const fileTypeColor = isPDFFile(report.file) ? '#e63946' : '#2a9d8f';
  
  card.innerHTML = `
    <div class="report-header">
      <div style="display: flex; align-items: center; gap: 0.75rem; margin-bottom: 0.5rem;">
        <div style="
          width: 40px;
          height: 40px;
          border-radius: 8px;
          background: ${fileTypeColor}15;
          color: ${fileTypeColor};
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        ">
          ${fileIcon}
        </div>
        <h3 class="report-title" style="margin: 0;">${escapeHtml(report.name)}</h3>
      </div>
      <div class="report-meta">
        <div class="meta-row">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
            <circle cx="12" cy="7" r="4"></circle>
          </svg>
          <span>Dr. ${escapeHtml(report.doctor)}</span>
        </div>
        <div class="meta-row">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
            <polyline points="9 22 9 12 15 12 15 22"></polyline>
          </svg>
          <span>${escapeHtml(report.hospital)}</span>
        </div>
        <div class="meta-row">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
            <line x1="16" y1="2" x2="16" y2="6"></line>
            <line x1="8" y1="2" x2="8" y2="6"></line>
            <line x1="3" y1="10" x2="21" y2="10"></line>
          </svg>
          <span>${reportDate}</span>
        </div>
        ${report.notes ? `
          <div class="meta-row" style="margin-top: 0.5rem;">
            <span style="font-style: italic; color: var(--text-light);">${escapeHtml(report.notes)}</span>
          </div>
        ` : ''}
      </div>
      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.75rem;">
        <div class="category-badge">${escapeHtml(report.category)}</div>
        <div class="category-badge" style="background: ${fileTypeColor}15; color: ${fileTypeColor};">${fileType}</div>
      </div>
    </div>
    <div class="report-actions">
      <button class="btn-view" onclick="previewReport(${report.id})" aria-label="View ${escapeHtml(report.name)}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
          <circle cx="12" cy="12" r="3"></circle>
        </svg>
        View
      </button>
      <button class="btn-download" onclick="downloadReport(${report.id})" aria-label="Download ${escapeHtml(report.name)}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="7 10 12 15 17 10"></polyline>
          <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
        Download
      </button>
      <button class="btn-delete" onclick="showDeleteConfirmation(${report.id})" aria-label="Delete ${escapeHtml(report.name)}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
          <polyline points="3 6 5 6 21 6"></polyline>
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
        </svg>
        Delete
      </button>
    </div>
  `;
  
  return card;
}

// DASHBOARD 

function updateDashboard() {
  // Total reports
  elements.totalReports.textContent = allReports.length;
  
  // Last upload
  if (allReports.length > 0) {
    const sorted = [...allReports].sort((a, b) => 
      new Date(b.uploadDate) - new Date(a.uploadDate)
    );
    const lastDate = new Date(sorted[0].uploadDate).toLocaleDateString('en-US', CONFIG.DATE_FORMAT_OPTIONS);
    elements.lastUpload.textContent = lastDate;
  } else {
    elements.lastUpload.textContent = '-';
  }
  
  // Category breakdown
  const categoryCount = {};
  allReports.forEach(report => {
    categoryCount[report.category] = (categoryCount[report.category] || 0) + 1;
  });
  
  elements.categoryStats.innerHTML = '';
  
  if (Object.keys(categoryCount).length === 0) {
    elements.categoryStats.innerHTML = '<div style="color: var(--text-light);">No data</div>';
  } else {
    Object.entries(categoryCount)
      .sort((a, b) => b[1] - a[1]) // Sort by count descending
      .forEach(([category, count]) => {
        const div = document.createElement('div');
        div.innerHTML = `
          <strong>${escapeHtml(category)}:</strong> ${count}
        `;
        elements.categoryStats.appendChild(div);
      });
  }
}

// REPORT ACTIONS

function isMobileDevice() {
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) 
    || window.innerWidth <= 768;
}

// PDF.js viewer state
let pdfDoc = null;
let currentPage = 1;
let totalPages = 0;
let currentScale = 1.0;
let pdfRendering = false;

async function renderPDFPage(pageNum, canvas, scale = 1.0) {
  if (!pdfDoc) return;
  
  try {
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: scale });
    
    const context = canvas.getContext('2d');
    canvas.height = viewport.height;
    canvas.width = viewport.width;
    
    const renderContext = {
      canvasContext: context,
      viewport: viewport
    };
    
    await page.render(renderContext).promise;
  } catch (error) {
    console.error('Error rendering page:', error);
  }
}

async function loadPDFWithPDFJS(file, container) {
  try {
    // Configure PDF.js worker
    if (typeof pdfjsLib !== 'undefined') {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
    
    // Read file as ArrayBuffer
    const arrayBuffer = await file.arrayBuffer();
    
    // Load PDF document
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    pdfDoc = await loadingTask.promise;
    totalPages = pdfDoc.numPages;
    currentPage = 1;
    
    // Determine scale based on device
    const containerWidth = container.clientWidth || 600;
    currentScale = isMobileDevice() ? containerWidth / 595 : 1.5; // 595 is standard PDF width
    
    // Create viewer HTML
    container.innerHTML = `
      <div id="pdfViewerContainer" style="
        width: 100%;
        height: 100%;
        display: flex;
        flex-direction: column;
        background: #525659;
        border-radius: 8px;
        overflow: hidden;
      ">
        <!-- Toolbar -->
        <div id="pdfToolbar" style="
          background: #2d3436;
          padding: 0.75rem 1rem;
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 0.5rem;
          border-bottom: 2px solid #1a1a1a;
        ">
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <button id="pdfPrevPage" style="
              background: #3a6ea5;
              color: white;
              border: none;
              padding: 0.5rem 0.75rem;
              border-radius: 6px;
              cursor: pointer;
              font-weight: 600;
              font-size: 0.875rem;
              display: flex;
              align-items: center;
              gap: 0.25rem;
            " title="Previous Page">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
                <polyline points="15 18 9 12 15 6"></polyline>
              </svg>
              <span style="display: none;">Prev</span>
            </button>
            
            <span id="pdfPageInfo" style="
              color: white;
              font-size: 0.875rem;
              font-weight: 600;
              padding: 0 0.5rem;
              white-space: nowrap;
            ">1 / 1</span>
            
            <button id="pdfNextPage" style="
              background: #3a6ea5;
              color: white;
              border: none;
              padding: 0.5rem 0.75rem;
              border-radius: 6px;
              cursor: pointer;
              font-weight: 600;
              font-size: 0.875rem;
              display: flex;
              align-items: center;
              gap: 0.25rem;
            " title="Next Page">
              <span style="display: none;">Next</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </button>
          </div>
          
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <button id="pdfZoomOut" style="
              background: #2a9d8f;
              color: white;
              border: none;
              padding: 0.5rem 0.75rem;
              border-radius: 6px;
              cursor: pointer;
              font-weight: 600;
              font-size: 0.875rem;
            " title="Zoom Out">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                <line x1="8" y1="11" x2="14" y2="11"></line>
              </svg>
            </button>
            
            <span id="pdfZoomLevel" style="
              color: white;
              font-size: 0.875rem;
              font-weight: 600;
              min-width: 50px;
              text-align: center;
            ">100%</span>
            
            <button id="pdfZoomIn" style="
              background: #2a9d8f;
              color: white;
              border: none;
              padding: 0.5rem 0.75rem;
              border-radius: 6px;
              cursor: pointer;
              font-weight: 600;
              font-size: 0.875rem;
            " title="Zoom In">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                <line x1="11" y1="8" x2="11" y2="14"></line>
                <line x1="8" y1="11" x2="14" y2="11"></line>
              </svg>
            </button>
          </div>
        </div>
        
        <!-- PDF Canvas Container -->
        <div id="pdfCanvasWrapper" style="
          flex: 1;
          overflow: auto;
          background: #525659;
          display: flex;
          justify-content: center;
          align-items: flex-start;
          padding: 1rem;
          -webkit-overflow-scrolling: touch;
        ">
          <div style="background: white; box-shadow: 0 4px 20px rgba(0,0,0,0.3);">
            <canvas id="pdfCanvas"></canvas>
          </div>
        </div>
        
        <!-- Loading indicator -->
        <div id="pdfLoading" style="
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          background: rgba(0,0,0,0.8);
          color: white;
          padding: 1rem 2rem;
          border-radius: 8px;
          display: none;
        ">
          <div style="display: flex; align-items: center; gap: 0.75rem;">
            <div style="
              width: 24px;
              height: 24px;
              border: 3px solid rgba(255,255,255,0.3);
              border-top-color: white;
              border-radius: 50%;
              animation: spin 0.8s linear infinite;
            "></div>
            <span>Loading page...</span>
          </div>
        </div>
      </div>
    `;
    
    // Get canvas element
    const canvas = document.getElementById('pdfCanvas');
    
    // Render first page
    await renderPDFPage(currentPage, canvas, currentScale);
    
    // Update page info
    updatePDFControls();
    
    // Setup event listeners
    setupPDFControls(canvas);
    
    return true;
  } catch (error) {
    console.error('Error loading PDF:', error);
    container.innerHTML = `
      <div style="
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        height: 100%;
        padding: 2rem;
        text-align: center;
        color: white;
      ">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 48px; height: 48px; margin-bottom: 1rem; color: #e63946;">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="15" y1="9" x2="9" y2="15"></line>
          <line x1="9" y1="9" x2="15" y2="15"></line>
        </svg>
        <h3 style="margin: 0 0 0.5rem 0;">Failed to load PDF</h3>
        <p style="margin: 0; color: #adb5bd; font-size: 0.875rem;">Please try downloading the file instead</p>
      </div>
    `;
    return false;
  }
}

function updatePDFControls() {
  const pageInfo = document.getElementById('pdfPageInfo');
  const zoomLevel = document.getElementById('pdfZoomLevel');
  const prevBtn = document.getElementById('pdfPrevPage');
  const nextBtn = document.getElementById('pdfNextPage');
  
  if (pageInfo) {
    pageInfo.textContent = `${currentPage} / ${totalPages}`;
  }
  
  if (zoomLevel) {
    zoomLevel.textContent = `${Math.round(currentScale * 100)}%`;
  }
  
  if (prevBtn) {
    prevBtn.disabled = currentPage <= 1;
    prevBtn.style.opacity = currentPage <= 1 ? '0.5' : '1';
    prevBtn.style.cursor = currentPage <= 1 ? 'not-allowed' : 'pointer';
  }
  
  if (nextBtn) {
    nextBtn.disabled = currentPage >= totalPages;
    nextBtn.style.opacity = currentPage >= totalPages ? '0.5' : '1';
    nextBtn.style.cursor = currentPage >= totalPages ? 'not-allowed' : 'pointer';
  }
}

function setupPDFControls(canvas) {
  const prevBtn = document.getElementById('pdfPrevPage');
  const nextBtn = document.getElementById('pdfNextPage');
  const zoomInBtn = document.getElementById('pdfZoomIn');
  const zoomOutBtn = document.getElementById('pdfZoomOut');
  const loading = document.getElementById('pdfLoading');
  
  if (prevBtn) {
    prevBtn.onclick = async () => {
      if (currentPage <= 1) return;
      currentPage--;
      loading.style.display = 'block';
      await renderPDFPage(currentPage, canvas, currentScale);
      updatePDFControls();
      loading.style.display = 'none';
    };
  }
  
  if (nextBtn) {
    nextBtn.onclick = async () => {
      if (currentPage >= totalPages) return;
      currentPage++;
      loading.style.display = 'block';
      await renderPDFPage(currentPage, canvas, currentScale);
      updatePDFControls();
      loading.style.display = 'none';
    };
  }
  
  if (zoomInBtn) {
    zoomInBtn.onclick = async () => {
      if (currentScale >= 3.0) return; // Max zoom
      currentScale += 0.25;
      loading.style.display = 'block';
      await renderPDFPage(currentPage, canvas, currentScale);
      updatePDFControls();
      loading.style.display = 'none';
    };
  }
  
  if (zoomOutBtn) {
    zoomOutBtn.onclick = async () => {
      if (currentScale <= 0.5) return; // Min zoom
      currentScale -= 0.25;
      loading.style.display = 'block';
      await renderPDFPage(currentPage, canvas, currentScale);
      updatePDFControls();
      loading.style.display = 'none';
    };
  }
}

async function previewReport(id) {
  const report = allReports.find(r => r.id === id);
  if (!report || !report.file) {
    showToast('Error', 'Report not found', 'error');
    return;
  }
  
  try {
    // Show modal
    elements.previewModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    
    // Get modal body
    const modalBody = elements.previewFrame.parentElement;
    
    // Check if file is an image or PDF
    if (isImageFile(report.file)) {
      // Image Preview
      await previewImage(report, modalBody);
    } else if (isPDFFile(report.file)) {
      // PDF Preview with PDF.js
      await previewPDF(report, modalBody);
    } else {
      showToast('Error', 'Unsupported file type', 'error');
      closePreviewModal();
      return;
    }
    
    // Focus trap
    elements.closeModal.focus();
    
  } catch (error) {
    console.error('Preview error:', error);
    showToast('Error', 'Failed to preview report', 'error');
  }
}

async function previewImage(report, modalBody) {
  // Create or get image viewer container
  let imageContainer = document.getElementById('imageViewerContainer');
  if (!imageContainer) {
    imageContainer = document.createElement('div');
    imageContainer.id = 'imageViewerContainer';
    imageContainer.style.cssText = `
      width: 100%;
      height: 100%;
      min-height: 500px;
      position: relative;
    `;
    modalBody.appendChild(imageContainer);
  }
  
  // Hide other viewers
  elements.previewFrame.style.display = 'none';
  const pdfContainer = document.getElementById('customPdfViewer');
  if (pdfContainer) pdfContainer.style.display = 'none';
  
  // Show image viewer
  imageContainer.style.display = 'block';
  
  // Create blob URL for image
  const url = URL.createObjectURL(report.file);
  
  // Store URL for cleanup
  elements.previewFrame.dataset.blobUrl = url;
  
  // Get correct file extension
  const extension = getFileExtension(report.file);
  
  // Create image viewer HTML
  imageContainer.innerHTML = `
    <div style="
      width: 100%;
      height: 100%;
      min-height: 500px;
      display: flex;
      flex-direction: column;
      background: #2d3436;
      border-radius: 8px;
      overflow: hidden;
    ">
      <!-- Toolbar -->
      <div style="
        background: #1a1a1a;
        padding: 0.75rem 1rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 0.5rem;
        border-bottom: 2px solid #000;
      ">
        <div style="display: flex; align-items: center; gap: 0.5rem;">
          <span style="
            color: white;
            font-size: 0.875rem;
            font-weight: 600;
          ">${escapeHtml(report.name)}</span>
        </div>
        
        <div style="display: flex; align-items: center; gap: 0.5rem;">
          <button id="imageZoomOut" style="
            background: #2a9d8f;
            color: white;
            border: none;
            padding: 0.5rem 0.75rem;
            border-radius: 6px;
            cursor: pointer;
            font-weight: 600;
            font-size: 0.875rem;
          " title="Zoom Out">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              <line x1="8" y1="11" x2="14" y2="11"></line>
            </svg>
          </button>
          
          <button id="imageZoomReset" style="
            background: #636e72;
            color: white;
            border: none;
            padding: 0.5rem 0.75rem;
            border-radius: 6px;
            cursor: pointer;
            font-weight: 600;
            font-size: 0.875rem;
          " title="Reset Zoom">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
              <polyline points="1 4 1 10 7 10"></polyline>
              <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
            </svg>
          </button>
          
          <button id="imageZoomIn" style="
            background: #2a9d8f;
            color: white;
            border: none;
            padding: 0.5rem 0.75rem;
            border-radius: 6px;
            cursor: pointer;
            font-weight: 600;
            font-size: 0.875rem;
          " title="Zoom In">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              <line x1="11" y1="8" x2="11" y2="14"></line>
              <line x1="8" y1="11" x2="14" y2="11"></line>
            </svg>
          </button>
          
          <a 
            href="${url}" 
            download="${escapeHtml(report.name)}.${extension}"
            style="
              background: #3a6ea5;
              color: white;
              border: none;
              padding: 0.5rem 0.75rem;
              border-radius: 6px;
              cursor: pointer;
              font-weight: 600;
              font-size: 0.875rem;
              text-decoration: none;
              display: flex;
              align-items: center;
              gap: 0.25rem;
            "
            title="Download Image"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 16px; height: 16px;">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
            <span>Download</span>
          </a>
        </div>
      </div>
      
      <!-- Image Container -->
      <div id="imageWrapper" style="
        flex: 1;
        overflow: auto;
        background: #525659;
        display: flex;
        justify-content: center;
        align-items: center;
        padding: 1rem;
        -webkit-overflow-scrolling: touch;
        position: relative;
      ">
        <img 
          id="previewImage" 
          src="${url}" 
          alt="${escapeHtml(report.name)}"
          style="
            max-width: 100%;
            max-height: 100%;
            object-fit: contain;
            transition: transform 0.3s ease;
            cursor: zoom-in;
            box-shadow: 0 4px 20px rgba(0,0,0,0.5);
          "
        />
      </div>
      
      <!-- Image Info -->
      <div style="
        background: #1a1a1a;
        padding: 0.5rem 1rem;
        color: #adb5bd;
        font-size: 0.8125rem;
        display: flex;
        justify-content: space-between;
        align-items: center;
      ">
        <span>${report.category} • ${formatFileSize(report.file.size)}</span>
        <span id="imageZoomDisplay">100%</span>
      </div>
    </div>
  `;
  
  // Setup image zoom controls
  setupImageZoom();
}

let imageScale = 1.0;

function setupImageZoom() {
  const img = document.getElementById('previewImage');
  const zoomInBtn = document.getElementById('imageZoomIn');
  const zoomOutBtn = document.getElementById('imageZoomOut');
  const zoomResetBtn = document.getElementById('imageZoomReset');
  const zoomDisplay = document.getElementById('imageZoomDisplay');
  
  function updateZoom(newScale) {
    imageScale = Math.max(0.5, Math.min(5.0, newScale)); // Min 50%, Max 500%
    img.style.transform = `scale(${imageScale})`;
    zoomDisplay.textContent = `${Math.round(imageScale * 100)}%`;
    
    // Update cursor
    img.style.cursor = imageScale >= 5.0 ? 'zoom-out' : 'zoom-in';
  }
  
  if (zoomInBtn) {
    zoomInBtn.onclick = () => updateZoom(imageScale + 0.25);
  }
  
  if (zoomOutBtn) {
    zoomOutBtn.onclick = () => updateZoom(imageScale - 0.25);
  }
  
  if (zoomResetBtn) {
    zoomResetBtn.onclick = () => updateZoom(1.0);
  }
  
  // Click to zoom
  if (img) {
    img.onclick = () => {
      if (imageScale >= 2.0) {
        updateZoom(1.0); // Reset if zoomed in
      } else {
        updateZoom(imageScale + 0.5); // Zoom in
      }
    };
  }
}

async function previewPDF(report, modalBody) {
  // Create or get PDF viewer container
  let pdfContainer = document.getElementById('customPdfViewer');
  if (!pdfContainer) {
    pdfContainer = document.createElement('div');
    pdfContainer.id = 'customPdfViewer';
    pdfContainer.style.cssText = `
      width: 100%;
      height: 100%;
      min-height: 500px;
      position: relative;
    `;
    modalBody.appendChild(pdfContainer);
  }
  
  // Hide other viewers
  elements.previewFrame.style.display = 'none';
  const imageContainer = document.getElementById('imageViewerContainer');
  if (imageContainer) imageContainer.style.display = 'none';
  
  // Show PDF viewer
  pdfContainer.style.display = 'block';
  
  // Show loading state
  pdfContainer.innerHTML = `
    <div style="
      width: 100%;
      height: 100%;
      min-height: 500px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      background: #2d3436;
      border-radius: 8px;
      color: white;
    ">
      <div style="
        width: 48px;
        height: 48px;
        border: 4px solid rgba(255,255,255,0.3);
        border-top-color: white;
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
        margin-bottom: 1rem;
      "></div>
      <p style="font-size: 1rem; font-weight: 600;">Loading PDF...</p>
      <p style="font-size: 0.875rem; color: #adb5bd; margin-top: 0.5rem;">
        ${escapeHtml(report.name)}
      </p>
    </div>
  `;
  
  // Load PDF with PDF.js
  await loadPDFWithPDFJS(report.file, pdfContainer);
}

function closePreviewModal() {
  // Clean up blob URL
  const blobUrl = elements.previewFrame.dataset.blobUrl;
  if (blobUrl) {
    URL.revokeObjectURL(blobUrl);
    delete elements.previewFrame.dataset.blobUrl;
  }
  
  // Clean up PDF.js
  if (pdfDoc) {
    pdfDoc.destroy();
    pdfDoc = null;
  }
  currentPage = 1;
  totalPages = 0;
  currentScale = 1.0;
  
  // Reset image zoom
  imageScale = 1.0;
  
  // Hide custom PDF viewer
  const customViewer = document.getElementById('customPdfViewer');
  if (customViewer) {
    customViewer.style.display = 'none';
    customViewer.innerHTML = '';
  }
  
  // Hide image viewer
  const imageViewer = document.getElementById('imageViewerContainer');
  if (imageViewer) {
    imageViewer.style.display = 'none';
    imageViewer.innerHTML = '';
  }
  
  // Hide mobile viewer if present
  const mobileViewer = document.getElementById('mobilePdfViewer');
  if (mobileViewer) {
    mobileViewer.style.display = 'none';
  }
  
  // Reset iframe
  elements.previewFrame.style.display = 'block';
  elements.previewModal.classList.add('hidden');
  elements.previewFrame.src = '';
  document.body.style.overflow = '';
}

function downloadReport(id) {
  const report = allReports.find(r => r.id === id);
  if (!report || !report.file) {
    showToast('Error', 'Report not found', 'error');
    return;
  }
  
  try {
    const url = URL.createObjectURL(report.file);
    const a = document.createElement('a');
    a.href = url;
    
    // Get correct file extension
    const extension = getFileExtension(report.file);
    a.download = `${report.name}.${extension}`;
    
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    showToast('Success', 'Download started', 'success', 2000);
    
  } catch (error) {
    console.error('Download error:', error);
    showToast('Error', 'Failed to download report', 'error');
  }
}

function showDeleteConfirmation(id) {
  const report = allReports.find(r => r.id === id);
  if (!report) {
    showToast('Error', 'Report not found', 'error');
    return;
  }
  
  pendingDeleteId = id;
  elements.deleteReportName.textContent = report.name;
  elements.deleteModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  
  // Focus delete button
  elements.confirmDelete.focus();
}

function closeDeleteModal() {
  pendingDeleteId = null;
  elements.deleteModal.classList.add('hidden');
  document.body.style.overflow = '';
}

async function confirmDeleteReport() {
  if (!pendingDeleteId) return;
  
  try {
    elements.confirmDelete.disabled = true;
    elements.confirmDelete.innerHTML = `
      <span class="spinner"></span>
      Deleting...
    `;
    
    await deleteReport(pendingDeleteId);
    
    showToast('Success', 'Report deleted successfully', 'success');
    closeDeleteModal();
    await loadReports();
    
  } catch (error) {
    console.error('Delete error:', error);
    showToast('Error', 'Failed to delete report', 'error');
  } finally {
    elements.confirmDelete.disabled = false;
    elements.confirmDelete.textContent = 'Delete Report';
  }
}

// VIEW CONTROLS 

function switchView(view) {
  currentView = view;
  
  if (view === 'grid') {
    elements.reportList.classList.remove('list-view');
    elements.gridView.classList.add('active');
    elements.listView.classList.remove('active');
    elements.gridView.setAttribute('aria-pressed', 'true');
    elements.listView.setAttribute('aria-pressed', 'false');
  } else {
    elements.reportList.classList.add('list-view');
    elements.listView.classList.add('active');
    elements.gridView.classList.remove('active');
    elements.listView.setAttribute('aria-pressed', 'true');
    elements.gridView.setAttribute('aria-pressed', 'false');
  }
  
  // Save preference
  try {
    localStorage.setItem('preferredView', view);
  } catch (error) {
    console.warn('Failed to save view preference:', error);
  }
}

function loadViewPreference() {
  try {
    const savedView = localStorage.getItem('preferredView');
    if (savedView && (savedView === 'grid' || savedView === 'list')) {
      switchView(savedView);
    }
  } catch (error) {
    console.warn('Failed to load view preference:', error);
  }
}

// FILTER CONTROLS 

function clearAllFilters() {
  elements.searchInput.value = '';
  elements.filterCategory.value = '';
  elements.filterDate.value = '';
  elements.clearSearch.classList.add('hidden');
  applyFiltersAndSort();
}

function clearSearchInput() {
  elements.searchInput.value = '';
  elements.clearSearch.classList.add('hidden');
  elements.searchInput.focus();
  applyFiltersAndSort();
}

// EVENT LISTENERS

function setupEventListeners() {
  // Form
  elements.uploadForm.addEventListener('submit', handleFormSubmit);
  elements.resetBtn.addEventListener('click', resetForm);
  elements.pdfFile.addEventListener('change', (e) => {
    updateFilePreview(e.target.files);
  });
  elements.removeFile.addEventListener('click', (e) => {
    e.stopPropagation();
    clearFilePreview();
  });
  elements.notes.addEventListener('input', updateNotesCount);
  
  // Real-time validation
  ['reportName', 'category', 'doctor', 'hospital', 'reportDate'].forEach(fieldId => {
    const field = elements[fieldId];
    if (field) {
      field.addEventListener('blur', () => {
        const errorElement = document.getElementById(`${fieldId}Error`);
        if (errorElement && errorElement.textContent) {
          // Re-validate this field
          const value = field.value.trim();
          if (value) {
            errorElement.textContent = '';
            field.closest('.form-group')?.classList.remove('error');
          }
        }
      });
    }
  });
  
  // Filters
  elements.searchInput.addEventListener('input', applyFiltersAndSort);
  elements.clearSearch.addEventListener('click', clearSearchInput);
  elements.filterCategory.addEventListener('change', applyFiltersAndSort);
  elements.filterDate.addEventListener('change', applyFiltersAndSort);
  elements.clearFilters.addEventListener('click', clearAllFilters);
  elements.sortBy.addEventListener('change', (e) => {
    currentSort = e.target.value;
    applyFiltersAndSort();
  });
  
  // View controls
  elements.gridView.addEventListener('click', () => switchView('grid'));
  elements.listView.addEventListener('click', () => switchView('list'));
  
  // Modals
  elements.closeModal.addEventListener('click', closePreviewModal);
  elements.previewModal.addEventListener('click', (e) => {
    if (e.target === elements.previewModal || e.target.classList.contains('modal-overlay')) {
      closePreviewModal();
    }
  });
  
  elements.cancelDelete.addEventListener('click', closeDeleteModal);
  elements.confirmDelete.addEventListener('click', confirmDeleteReport);
  elements.deleteModal.addEventListener('click', (e) => {
    if (e.target === elements.deleteModal || e.target.classList.contains('modal-overlay')) {
      closeDeleteModal();
    }
  });
  
  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    // Escape to close modals
    if (e.key === 'Escape') {
      if (!elements.previewModal.classList.contains('hidden')) {
        closePreviewModal();
      }
      if (!elements.deleteModal.classList.contains('hidden')) {
        closeDeleteModal();
      }
    }
  });
  
  // Set max date for report date (today)
  const today = new Date().toISOString().split('T')[0];
  elements.reportDate.setAttribute('max', today);
}

// GLOBAL FUNCTIONS FOR HTML ONCLICK
// Make functions globally available for onclick handlers
window.previewReport = previewReport;
window.downloadReport = downloadReport;
window.showDeleteConfirmation = showDeleteConfirmation;

// INITIALIZATION (*imp*) check if db error happens 

async function init() {
  try {
    // Show loading overlay
    elements.loadingOverlay?.classList.remove('hidden');
    
    // Initialize database
    await initDB();
    
    // Setup event listeners
    setupEventListeners();
    
    // Setup drag and drop
    setupDragAndDrop();
    
    // Load view preference
    loadViewPreference();
    
    // Load reports
    await loadReports();
    
    // Set initial notes count
    updateNotesCount();
    
  } catch (error) {
    console.error('Initialization error:', error);
    showToast('Initialization Error', 'Failed to initialize app. Please refresh the page.', 'error', 10000);
  } finally {
    elements.loadingOverlay?.classList.add('hidden');
  }
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

// Service Worker registration (for PWA support - optional)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // Uncomment to register service worker
    // navigator.serviceWorker.register('/sw.js').catch(err => {
    //   console.warn('Service Worker registration failed:', err);
    // });
  });
}