import React from 'react';
import { Navigate } from 'react-router-dom';

// One integrated EDMS: legacy /documents entry now opens the Cloudflare D1 File Manager.
export const CustomsDocumentManagerPage: React.FC = () => <Navigate to="/file-manager" replace />;
