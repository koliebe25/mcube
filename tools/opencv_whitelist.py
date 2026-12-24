core = {'': ['countNonZero','meanStdDev','vconcat'], 'Algorithm': []}
imgproc = {'': ['cvtColor','resize','warpPerspective','getPerspectiveTransform','Laplacian','fillConvexPoly','GaussianBlur','rectangle','ellipse','pyrDown']}
video = {'': ['calcOpticalFlowPyrLK','buildOpticalFlowPyramid']}
features2d = {'Feature2D': ['detect','compute','detectAndCompute'], 'ORB': ['create','setPatchSize','setFastThreshold'], 'DescriptorMatcher': ['add','clear','knnMatch'], 'BFMatcher': ['create','BFMatcher']}
calib3d = {'': ['findHomography']}
white_list = makeWhiteList([core, imgproc, video, features2d, calib3d])
