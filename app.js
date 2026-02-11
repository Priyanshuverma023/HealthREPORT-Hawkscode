/* ================= CONFIGURATION ================= */

const CONFIG = {
  DB_NAME: 'HealthReportDB',
  DB_VERSION: 2,
  STORE_NAME: 'reports',
  MAX_FILE_SIZE: 5 * 1024 * 1024, // 5MB
  ALLOWED_FILE_TYPE: 'application/pdf',
  TOAST_DURATION: 4000,
  MAX_REPORT_NAME_LENGTH: 100,
  MAX_NOTES_LENGTH: 500,
  DATE_FORMAT_OPTIONS: { year: 'numeric', month: 'short', day: 'numeric' }
};

/* ================= STATE ================= */

let db = null;
let allReports = [];
let currentView = 'grid';
let currentSort = 'newest';
let pendingDeleteId = null;
const activeToasts = new Map();

/* ================= DOM ELEMENTS ================= */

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

/* ================= TOAST NOTIFICATIONS ================= */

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

/* ================= DATABASE OPERATIONS ================= */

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

/* ================= VALIDATION ================= */

function sanitizeInput(input) {
  if (typeof input !== 'string') return '';
  return input.trim().replace(/\s+/g, ' ');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function validateFile(file) {
  const errors = [];
  
  if (!file) {
    errors.push('Please select a file');
    return errors;
  }
  
  if (file.type !== CONFIG.ALLOWED_FILE_TYPE) {
    errors.push('Only PDF files are allowed');
  }
  
  if (file.size > CONFIG.MAX_FILE_SIZE) {
    const maxSizeMB = CONFIG.MAX_FILE_SIZE / (1024 * 1024);
    errors.push(`File size must not exceed ${maxSizeMB}MB`);
  }
  
  if (file.size === 0) {
    errors.push('File is empty');
  }
  
  return errors;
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

/* ================= FILE HANDLING ================= */

function formatFileSize(bytes) {
  if (bytes === 0) return '0 Bytes';
  
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
}

function updateFilePreview(file) {
  if (!file) {
    elements.filePreview.classList.add('hidden');
    return;
  }
  
  elements.fileName.textContent = file.name;
  elements.fileSize.textContent = formatFileSize(file.size);
  elements.filePreview.classList.remove('hidden');
  elements.dropArea.style.display = 'none';
}

function clearFilePreview() {
  elements.pdfFile.value = '';
  elements.filePreview.classList.add('hidden');
  elements.dropArea.style.display = 'block';
  
  const errorElement = document.getElementById('pdfFileError');
  if (errorElement) {
    errorElement.textContent = '';
  }
}

/* ================= FORM HANDLING ================= */

async function handleFormSubmit(event) {
  event.preventDefault();
  
  clearFormErrors();
  
  const file = elements.pdfFile.files[0];
  
  // Collect form data
  const formData = {
    name: sanitizeInput(elements.reportName.value),
    category: elements.category.value,
    doctor: sanitizeInput(elements.doctor.value),
    hospital: sanitizeInput(elements.hospital.value),
    reportDate: elements.reportDate.value,
    notes: sanitizeInput(elements.notes.value),
    uploadDate: new Date().toISOString(),
    file: file
  };
  
  // Validate form data
  const formErrors = validateFormData(formData);
  
  // Validate file
  const fileErrors = validateFile(file);
  if (fileErrors.length > 0) {
    formErrors.pdfFile = fileErrors[0];
  }
  
  // Show errors if any
  if (Object.keys(formErrors).length > 0) {
    showFormErrors(formErrors);
    showToast('Validation Error', 'Please fix the errors and try again', 'error');
    return;
  }
  
  // Check for duplicates
  try {
    const existingReports = await getAllReports();
    
    if (isDuplicate(formData, existingReports)) {
      showToast('Duplicate Report', 'A report with the same name, date, and file size already exists', 'warning');
      return;
    }
    
    // Show loading state
    elements.uploadBtn.classList.add('loading');
    elements.uploadBtn.disabled = true;
    
    // Add report to database
    await addReport(formData);
    
    showToast('Success', 'Report uploaded successfully', 'success');
    resetForm();
    await loadReports();
    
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

/* ================= DRAG AND DROP ================= */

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

/* ================= REPORTS DISPLAY ================= */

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
  
  card.innerHTML = `
    <div class="report-header">
      <h3 class="report-title">${escapeHtml(report.name)}</h3>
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
      <div class="category-badge">${escapeHtml(report.category)}</div>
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

/* ================= DASHBOARD ================= */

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

/* ================= REPORT ACTIONS ================= */

function previewReport(id) {
  const report = allReports.find(r => r.id === id);
  if (!report || !report.file) {
    showToast('Error', 'Report not found', 'error');
    return;
  }
  
  try {
    const url = URL.createObjectURL(report.file);
    elements.previewFrame.src = url;
    elements.previewModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    
    // Focus trap
    elements.closeModal.focus();
    
    // Cleanup URL when modal closes
    elements.closeModal.addEventListener('click', () => {
      URL.revokeObjectURL(url);
    }, { once: true });
    
  } catch (error) {
    console.error('Preview error:', error);
    showToast('Error', 'Failed to preview report', 'error');
  }
}

function closePreviewModal() {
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
    a.download = `${report.name}.pdf`;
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

/* ================= VIEW CONTROLS ================= */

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

/* ================= FILTER CONTROLS ================= */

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

/* ================= EVENT LISTENERS ================= */

function setupEventListeners() {
  // Form
  elements.uploadForm.addEventListener('submit', handleFormSubmit);
  elements.resetBtn.addEventListener('click', resetForm);
  elements.pdfFile.addEventListener('change', (e) => {
    updateFilePreview(e.target.files[0]);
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

/* ================= GLOBAL FUNCTIONS FOR HTML ONCLICK ================= */

// Make functions globally available for onclick handlers
window.previewReport = previewReport;
window.downloadReport = downloadReport;
window.showDeleteConfirmation = showDeleteConfirmation;

/* ================= INITIALIZATION ================= */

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