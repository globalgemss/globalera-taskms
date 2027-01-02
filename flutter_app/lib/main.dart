import 'package:flutter/material.dart';
import 'services/api.dart';
import 'screens/login_screen.dart';
import 'screens/main_shell.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await TaskMsApi.restore();
  runApp(const GlobalEraTaskMsApp());
}

class GlobalEraTaskMsApp extends StatefulWidget {
  const GlobalEraTaskMsApp({super.key});

  @override
  State<GlobalEraTaskMsApp> createState() => _GlobalEraTaskMsAppState();
}

class _GlobalEraTaskMsAppState extends State<GlobalEraTaskMsApp> {
  bool _loggedIn = TaskMsApi.token != null && TaskMsApi.profile != null;

  void _onAuthChanged() {
    setState(() {
      _loggedIn = TaskMsApi.token != null && TaskMsApi.profile != null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final seed = const Color(0xFF2563EB);
    return MaterialApp(
      title: 'Global Era TaskMS',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: seed,
          brightness: Brightness.light,
          surface: const Color(0xFFF4F6FA),
        ),
        scaffoldBackgroundColor: const Color(0xFFF4F6FA),
        appBarTheme: const AppBarTheme(
          backgroundColor: Color(0xFFFFFFFF),
          foregroundColor: Color(0xFF0F172A),
          elevation: 0,
          scrolledUnderElevation: 1,
          centerTitle: false,
        ),
        cardTheme: CardThemeData(
          color: Colors.white,
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
        ),
        inputDecorationTheme: InputDecorationTheme(
          filled: true,
          fillColor: Colors.white,
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: const BorderSide(color: Color(0xFFCBD5E1)),
          ),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
        ),
      ),
      home: _loggedIn
          ? MainShell(onLogout: _onAuthChanged)
          : LoginScreen(onLoggedIn: _onAuthChanged),
    );
  }
}
